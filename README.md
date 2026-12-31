# WhatsApp Password Automation

This project logs in to a configured website, generates a random 4–6 digit client password, updates it on the website, and sends that password through WhatsApp using the destinations configured in `main.py`.

The website must match the form fields and login flow used in `website_session.py` and `playwright_website.py`.

## Sending schedule

- Runs every 30 minutes while the program is running.
- Sends only between **8:30 AM and 4:30 PM, Asia/Kolkata (IST)**, Monday through Saturday.
- Skips Sundays.
- Checks the time again after updating the website, before submitting the message.

Checks run relative to when the program starts; they are not aligned to fixed clock times. Leave the computer awake and the process running. Outside the sending window, it keeps running and checks again after 30 minutes. Restarting the program during the window triggers an immediate update and send.

## Requirements

- Python 3.11 or newer.
- Node.js 22 and npm (matching the included Docker setup).
- A WhatsApp account linked to the automation.
- Website access and its login password.
- Internet access for installation, website access, and WhatsApp.

For Docker, use the Docker setup below; Python, Node.js, and browsers are installed inside the image. The Windows and Linux setup sections are for running directly on your computer.

Run all commands from the project directory. The project uses two browser installations: Playwright Chromium for the website and Puppeteer Chrome for WhatsApp.

## Windows setup

Install Python and Node.js, ensuring both are available in your terminal. Open PowerShell in the project directory.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip install tzdata
.\.venv\Scripts\python.exe -m playwright install chromium
npm ci
npx puppeteer browsers install chrome
```

`tzdata` provides the timezone database needed for `Asia/Kolkata` on Windows. These commands use the virtual environment directly, so PowerShell script activation is unnecessary.

After completing the configuration below, start the automation:

```powershell
.\.venv\Scripts\python.exe main.py
```

## Linux setup

On Debian or Ubuntu, install Python and virtual environment support:

```bash
sudo apt-get update
sudo apt-get install -y python3 python3-venv
```

Install Node.js 22 and npm using your preferred installation method, then run:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m playwright install --with-deps chromium
npm ci
npx puppeteer browsers install chrome
```

Playwright's `--with-deps` option installs system browser dependencies and may request sudo access. Other Linux distributions require their corresponding system packages.

After completing the configuration below, start the automation:

```bash
.venv/bin/python main.py
```

## Configuration

Create a file named `.env` in the project directory:

```dotenv
URL=https://your-website.example/login
Password=your-website-login-password
```

Use the exact variable names shown above. Replace the example values with your website URL and login password. Keep `.env` private; it is already excluded from Git.

The schedule settings are also in `main.py`:

```python
WaitTime = 60*30
IST = ZoneInfo("Asia/Kolkata")
SEND_START = clock_time(8, 30)
SEND_END = clock_time(16, 30)
```

Restart the program after changing configuration or code.

## Docker setup (Windows and Linux)

The included `Dockerfile` installs Python, Node.js, both browsers, and their dependencies. On Windows, use Docker Desktop with Linux containers enabled. On Linux, use Docker Engine or Docker Desktop.

Create `.env` as described in Configuration and finish any changes to `main.py` before building. Run these commands from the project directory; they work in PowerShell and Bash.

Build the image:

```bash
docker build -t whatsapp-automation .
```

Start the container in the foreground for the first WhatsApp QR scan:

```bash
docker run --name whatsapp-automation --init --env-file .env --shm-size=1g -v whatsapp-auth:/app/.wwebjs_auth -v whatsapp-cache:/app/.wwebjs_cache whatsapp-automation
```

Scan the terminal QR code from WhatsApp's **Linked devices → Link a device** menu. The named volumes preserve authentication and cache between container replacements. Existing local WhatsApp sessions are excluded from the image, so the container may need its own QR scan. Keep the authentication volume private.

Once linked, open another terminal to stop the container and enable automatic restarts:

```bash
docker stop whatsapp-automation
docker update --restart unless-stopped whatsapp-automation
docker start whatsapp-automation
```

View logs or stop the automation:

```bash
docker logs --tail 100 -f whatsapp-automation
docker stop whatsapp-automation
```

Press Ctrl+C to exit log following. Start a stopped container again with `docker start whatsapp-automation`. Docker must be running and the host computer must stay awake for the automation to work. The schedule uses IST regardless of the host timezone.

After changing source code, rebuild the image and recreate the container:

```bash
docker stop whatsapp-automation
docker rm whatsapp-automation
docker build -t whatsapp-automation .
docker run -d --name whatsapp-automation --init --restart unless-stopped --env-file .env --shm-size=1g -v whatsapp-auth:/app/.wwebjs_auth -v whatsapp-cache:/app/.wwebjs_cache whatsapp-automation
```

Recreating the container also applies changes to `.env`. The named volumes remain available after `docker rm`; reuse them to keep the linked session. `.env` is excluded from the build context and supplied at runtime with `--env-file`.

## Link WhatsApp and run

1. Start `main.py` using the command for your operating system.
2. On the first run, a QR code appears in the terminal.
3. Open WhatsApp on your phone, go to **Linked devices → Link a device**, and scan it.
4. Wait for WhatsApp initialization to complete.
5. Leave the program running. Press **Ctrl+C** to stop it.

The linked session is stored in `.wwebjs_auth/` and reused on later runs. Keep that directory private. Both browsers run headlessly; you interact with authentication through the terminal QR code.

The website password is updated before WhatsApp submission. If sending fails, the website may already have the new password. A server acknowledgement confirms WhatsApp accepted a message; it does not guarantee that recipients received or read it. If a batch fails partway through, check the terminal output and WhatsApp before retrying, because some messages may already have been sent.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| `python`, `py`, `node`, or `npm` is unavailable | Install the required runtime and reopen the terminal so PATH changes take effect. |
| `No time zone found with key Asia/Kolkata` | Install `tzdata` using the virtual environment's Python: `python -m pip install tzdata`. |
| Playwright cannot find Chromium | Run the virtual environment's Python with `-m playwright install chromium`. |
| Puppeteer cannot find Chrome | Run `npx puppeteer browsers install chrome` from the project directory. |
| Browser reports missing Linux libraries | Run the virtual environment's Python with `-m playwright install-deps chromium`. |
| Website login or password update fails | Check `.env`, website availability, and whether its fields still match the selectors in the Python files. |
| No scheduled messages | Check IST time, the Sunday exclusion, computer sleep, and whether the process is still running. |
| Startup times out | Check the terminal QR code and network connection, then restart and relink if required. |
| Send status is unknown | Inspect WhatsApp and the terminal output before retrying to avoid duplicates. |

## Project files

| File | Purpose |
| --- | --- |
| `main.py` | Runs the scheduled website update and WhatsApp send loop. |
| `website_session.py` | Loads environment variables, opens the website, and logs in. |
| `playwright_website.py` | Generates and updates the client password. |
| `whatsapp_pipe.py` | Connects Python to the Node.js sender and provides the manual CLI. |
| `whatsapp_sender.js` | Links WhatsApp, sends messages, and checks acknowledgements. |
| `requirements.txt` | Python dependencies. |
| `package.json` / `package-lock.json` | Node.js dependencies and locked versions. |
| `Dockerfile` | Container setup for running the automation. |
| `conftest.py` | Shared Playwright fixture for pytest. |
