from whatsapp_pipe import WhatsAppSender
import time
from datetime import datetime, time as clock_time
from zoneinfo import ZoneInfo
from playwright_website import Get_Message_from_Website
from playwright.sync_api import sync_playwright
from website_session import authenticated_page as open_authenticated_page

WaitTime = 60*30 # 30 minutes between runs.
IST = ZoneInfo("Asia/Kolkata")
SEND_START = clock_time(8, 30)
SEND_END = clock_time(16, 30)


def can_send(now):
    local_now = now.astimezone(IST)
    return (
        local_now.weekday() != 6
        and SEND_START <= local_now.time() <= SEND_END
    )

# Add each target group's exact WhatsApp name here.
GROUP_NAMES = ["Automation", "Auto"]

with (
    sync_playwright() as playwright,
    WhatsAppSender(GROUP_NAMES) as sender,
):
    while True:
        if can_send(datetime.now(IST)):
            with open_authenticated_page(playwright) as authenticated_page:
                message = Get_Message_from_Website(authenticated_page)
            # Fetching the website may take us past the sending window.
            if can_send(datetime.now(IST)):
                sender.send(message)
        time.sleep(WaitTime)
        
