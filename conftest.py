import pytest
from playwright.sync_api import sync_playwright

from website_session import authenticated_page as open_authenticated_page


@pytest.fixture(scope="function")
def authenticated_page():
    with sync_playwright() as playwright:
        with open_authenticated_page(playwright) as page:
            yield page
