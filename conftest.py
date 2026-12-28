from contextlib import contextmanager
from playwright.sync_api import Playwright
import os
from dotenv import load_dotenv
load_dotenv()

@contextmanager
def authenticated_page(playwright: Playwright):
    Browser = playwright.chromium.launch(headless = True)
    try:
        URL = os.getenv("URL")
        Context = Browser.new_context()
        page = Context.new_page()
        page.goto(URL)
        SearchField = page.get_by_placeholder("Enter Password")
        SearchField.fill(os.getenv("Password"))
        LoginButton = page.get_by_role("button", name = "Login")
        LoginButton.click()
        page.locator("tbody").wait_for()
        yield page
    finally:
        Browser.close()
