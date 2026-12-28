'use strict';

const path = require('node:path');
const { Client, LocalAuth, MessageAck } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

function emit(data) {
  process.stdout.write(JSON.stringify(data) + '\n');
}

const GROUP_NAME = process.env.WA_GROUP_NAME;

if (!GROUP_NAME) {
  emit({
    event: 'fatal',
    error: 'Set WA_GROUP_NAME to the exact target group name.',
  });
  process.exit(1);
}

const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: path.join(__dirname, '.wwebjs_auth'),
  }),
  puppeteer: {
    executablePath: '/usr/bin/chromium',
    headless: true,
  },
});

let ready = false;
let groupId = null;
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
    id.length > 128 ||
    typeof request.message !== 'string' ||
    !request.message.trim() ||
    request.message.length > 4096
  ) {
    emit({
      event: 'error',
      id,
      error: 'Provide a string id and nonempty message, maximum 4096 characters.',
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

  try {
    const result = await sendWithServerAck(groupId, request.message);

    emit({
      event: 'submitted',
      status: 'server_acknowledged',
      id,
      message_id: result.message.id._serialized,
      ack: result.ack,
    });
  } catch (error) {
    ready = false;

    emit({
      event: 'error',
      id,
      status: 'unknown',
      error: `Send could not be confirmed: ${error.message}`,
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
});

client.on('loading_screen', (percent, message) => {
  console.error(`Loading ${percent}%: ${message}`);
});

client.on('ready', async () => {
  ready = false;

  try {
    console.error('WhatsApp ready. Reading chats...');

    const chats = await client.getChats();

    console.error(`Retrieved ${chats.length} chats.`);

    const matches = chats.filter(
      (chat) => chat.isGroup && chat.name === GROUP_NAME
    );

    if (matches.length !== 1) {
      emit({
        event: 'fatal',
        error: `Expected one group named "${GROUP_NAME}"; found ${matches.length}.`,
      });

      await shutdown(1);
      return;
    }

    groupId = matches[0].id._serialized;
    ready = true;

    console.error('Target group selected.');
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