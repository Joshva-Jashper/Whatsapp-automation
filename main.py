from whatsapp_pipe import WhatsAppSender
import time
from datetime import datetime
from zoneinfo import ZoneInfo
from playwright_website import Get_Message_from_Website
from playwright.sync_api import sync_playwright
from conftest import authenticated_page as open_authenticated_page

WaitTime = 60*30  # 30 mins wait.
IST = ZoneInfo("Asia/Kolkata")

with (
    sync_playwright() as playwright,
    open_authenticated_page(playwright) as authenticated_page,
    WhatsAppSender('Automation') as sender,
):
    while True:
        if datetime.now(IST).weekday() != 6:
            message = Get_Message_from_Website(authenticated_page)
            sender.send(message)
        time.sleep(WaitTime)
        
