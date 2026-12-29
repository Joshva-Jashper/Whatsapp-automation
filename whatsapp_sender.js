'use strict';

const path = require('node:path');
const { Client, LocalAuth, MessageAck } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

function emit(data) {
  process.stdout.write(JSON.stringify(data) + '\n');
}

let groupNames;
try {
  groupNames = process.env.WA_GROUP_NAMES
    ? JSON.parse(process.env.WA_GROUP_NAMES)
    : [process.env.WA_GROUP_NAME];
  if (!Array.isArray(groupNames) || !groupNames.length ||
      groupNames.some((name) => typeof name !== 'string' || !name.trim())) {
    throw new Error('Provide at least one nonempty group name.');
  }
  groupNames = [...new Set(groupNames)];
} catch (error) {
  emit({ event: 'fatal', error: `Invalid target groups: ${error.message}` });
  process.exit(1);
}

const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: path.join(__dirname, '.wwebjs_auth'),
  }),
  puppeteer: {
    executablePath: require('puppeteer').executablePath(),
    headless: true,
    args: process.env.WA_DOCKER === '1'
      ? ['--no-sandbox', '--disable-dev-shm-usage']
      : [],
  },
});

let ready = false;
let targetGroups = [];
let busy = false;
let stopping = false;

// Wait automatically for server acknowledgement.
// This confirms server acceptance, not recipient delivery.
function sendWithServerAck(chatId, text, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    let target = null;
    let settled = false;

    const earlyAcks = new Map();

    const timer = setTimeout(() => {
      finish(new Error(
        'No server acknowledgement within 45 seconds. ' +
        'Send status is unknown; do not retry blindly.'
      ));
    }, timeoutMs);

    function finish(error, ack) {
      if (settled) return;

      settled = true;
      clearTimeout(timer);
      client.removeListener('message_ack', onAck);

      if (error) {
        reject(error);
      } else {
        resolve({ message: target, ack });
      }
    }

    function check(ack) {
      if (ack === MessageAck.ACK_ERROR) {
        finish(new Error(
          'WhatsApp reported an acknowledgement error. ' +
          'Check the message before retrying.'
        ));
      } else if (ack >= MessageAck.ACK_SERVER) {
        finish(null, ack);
      }
    }

    function onAck(message, ack) {
      if (!message.fromMe || message.to !== chatId) return;

      if (target) {
        if (message.id._serialized === target.id._serialized) {
          check(ack);
        }
      } else {
        earlyAcks.set(message.id._serialized, ack);
      }
    }

    // Listen before sending to avoid missing an immediate ACK.
    client.on('message_ack', onAck);

    Promise.resolve()
      .then(() => client.sendMessage(chatId, text))
      .then((sent) => {
        if (settled) return;

        target = sent;
        check(earlyAcks.get(sent.id._serialized) ?? sent.ack);
      })
      .catch((error) => finish(error));
  });
}

async function shutdown(code) {
  if (stopping) return;

  stopping = true;
  ready = false;

  const deadline = setTimeout(() => process.exit(code), 10000);
  deadline.unref();

  try {
    await client.destroy();
  } catch {
    // Preserve the requested exit status.
  }

  process.exit(code);
}

async function handleLine(line) {
  let request;

  try {
    request = JSON.parse(line);
  } catch {
    emit({
      event: 'error',
      id: null,
      error: 'Input must be one JSON object per line.',
    });
    return;
  }

  const id = typeof request?.id === 'string' ? request.id : null;

  if (
  !id ||
  typeof request.message !== 'string' ||
  !request.message.trim()
) {
  emit({
    event: 'error',
    id,
    error: 'Provide a string id and a nonempty text message.',
  });
  return;
}
  if (!ready || stopping) {
    emit({
      event: 'error',
      id,
      error: 'WhatsApp is not ready.',
    });
    return;
  }

  if (busy) {
    emit({
      event: 'error',
      id,
      error: 'Another send is in progress.',
    });
    return;
  }

  busy = true;
  const submitted = [];
  let currentGroup = null;

  try {
    for (const group of targetGroups) {
      currentGroup = group;
      const result = await sendWithServerAck(group.id, request.message);
      submitted.push({
        group: group.name,
        message_id: result.message.id._serialized,
        ack: result.ack,
      });
    }

    emit({
      event: 'submitted',
      status: 'server_acknowledged',
      id,
      groups: submitted,
      ...(submitted.length === 1 ? {
        message_id: submitted[0].message_id,
        ack: submitted[0].ack,
      } : {}),
    });
  } catch (error) {
    ready = false;

    emit({
      event: 'error',
      id,
      status: 'unknown',
      groups: submitted,
      failed_group: currentGroup?.name,
      error: `Send to "${currentGroup?.name}" could not be confirmed: ${error.message}. ` +
        `${submitted.length} group(s) already acknowledged; do not retry the whole batch blindly.`,
    });

    // Stop rather than automatically retry a possibly sent message.
    void shutdown(1);
  } finally {
    busy = false;
  }
}

// Receive one JSON request per line from Python.
let pending = '';

process.stdin.setEncoding('utf8');

process.stdin.on('data', (chunk) => {
  pending += chunk;

  let end;

  while ((end = pending.indexOf('\n')) !== -1) {
    const line = pending.slice(0, end);
    pending = pending.slice(end + 1);

    if (line.length > 65536) {
      emit({ event: 'fatal', error: 'Input line is too large.' });
      void shutdown(1);
      return;
    }

    if (line.trim()) {
      void handleLine(line);
    }
  }

  if (pending.length > 65536) {
    emit({ event: 'fatal', error: 'Input line is too large.' });
    void shutdown(1);
  }
});

process.stdin.on('end', () => void shutdown(0));
process.stdin.on('error', () => void shutdown(1));
process.stdout.on('error', () => void shutdown(1));

client.on('qr', (qr) => {
  ready = false;

  console.error('WhatsApp > Linked devices > Link a device: scan this QR.');

  qrcode.generate(qr, { small: true }, (rendered) => {
    console.error(rendered);
  });
});

client.on('authenticated', () => {
  console.error('Authentication accepted.');
  emit({ event: 'authenticated' });
});

client.on('loading_screen', (percent, message) => {
  console.error(`Loading ${percent}%: ${message}`);
});

client.on('ready', async () => {
  ready = false;

  try {
    console.error('WhatsApp ready. Reading chats...');
    emit({ event: 'resolving_groups' });

    // getChats() refreshes metadata and last messages for every chat. Read only
    // local names/IDs so an unrelated group's network request cannot block us.
    // WAWebCollections is also the collection used by this version of getChats.
    const chats = await client.pupPage.evaluate(() => {
      return window.require('WAWebCollections').Chat.getModelsArray()
        .map((chat) => ({
          id: chat.id?._serialized || chat.id?.$1,
          name: chat.formattedTitle || chat.name || chat.groupMetadata?.subject,
        }))
        .filter((chat) => typeof chat.id === 'string' && chat.id.endsWith('@g.us'));
    });

    console.error(`Read ${chats.length} group names from the local chat list.`);

    const resolvedGroups = [];
    for (const name of groupNames) {
      const matches = chats.filter((chat) => chat.name === name);
      if (matches.length !== 1) {
        emit({
          event: 'fatal',
          error: `Expected one group named "${name}"; found ${matches.length}.`,
        });
        await shutdown(1);
        return;
      }
      resolvedGroups.push({ name, id: matches[0].id });
    }

    targetGroups = resolvedGroups;
    ready = true;

    console.error(`${targetGroups.length} target group(s) selected.`);
    emit({ event: 'ready' });
  } catch (error) {
    console.error('Group lookup failed:', error);

    emit({
      event: 'fatal',
      error: `Group lookup failed: ${error.message}`,
    });

    void shutdown(1);
  }
});

client.on('auth_failure', () => {
  ready = false;

  emit({
    event: 'auth_failure',
    error: 'Authentication failed. Restart and relink if required.',
  });

  void shutdown(1);
});

client.on('disconnected', (reason) => {
  ready = false;

  emit({
    event: 'disconnected',
    error: `WhatsApp disconnected: ${String(reason)}`,
  });

  void shutdown(1);
});

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

client.initialize().catch((error) => {
  console.error('Initialization failed:', error);

  emit({
    event: 'fatal',
    error: `Initialization failed: ${error.message}`,
  });

  void shutdown(1);
});
