from whatsapp_pipe import WhatsAppSender
import time
from datetime import datetime
from zoneinfo import ZoneInfo
from playwright_website import Get_Message_from_Website
from playwright.sync_api import sync_playwright
from website_session import authenticated_page as open_authenticated_page

WaitTime = 60*30 # 1 minute between runs (testing).
IST = ZoneInfo("Asia/Kolkata")

# Add each target group's exact WhatsApp name here.
GROUP_NAMES = ["Automation", "Auto"]

with (
    sync_playwright() as playwright,
    WhatsAppSender(GROUP_NAMES) as sender,
):
    while True:
        if datetime.now(IST).weekday() != 6:
            with open_authenticated_page(playwright) as authenticated_page:
                message = Get_Message_from_Website(authenticated_page)
            sender.send(message)
        time.sleep(WaitTime)
        
