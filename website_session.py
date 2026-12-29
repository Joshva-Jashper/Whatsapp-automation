from contextlib import contextmanager
from playwright.sync_api import Page, Playwright
import os
from dotenv import load_dotenv
load_dotenv()

def login(page: Page):
    page.get_by_placeholder("Enter Password").fill(os.getenv("Password"))
    page.get_by_role("button", name="Login", exact=True).click()
    page.locator("tbody").wait_for()

@contextmanager
def authenticated_page(playwright: Playwright):
    Browser = playwright.chromium.launch(headless = True)
    try:
        URL = os.getenv("URL")
        Context = Browser.new_context()
        page = Context.new_page()
        page.goto(URL)
        login(page)
        yield page
    finally:
        Browser.close()
