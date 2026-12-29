from playwright.sync_api import Page, expect
from faker import Faker

fake = Faker()

def _can_paginate(button):
    return (
        button.count() > 0
        and button.is_enabled()
        and "disabled" not in (button.get_attribute("class") or "").split()
        and button.get_attribute("aria-disabled") != "true"
    )


def Get_Message_from_Website(authenticated_page: Page):
    length = fake.random_int(min=4, max=6)
    password = fake.numerify("#" * length)
    NewClientPassword = authenticated_page.get_by_placeholder("New Client Password")
    NewClientPassword.fill(password)
    ConfirmClientPassword = authenticated_page.get_by_placeholder("Confirm Client Password")
    ConfirmClientPassword.fill(password)
    confirm_button = authenticated_page.locator('button[name="set_client_password"]')
    confirm_button.click()
    SuccessText = authenticated_page.get_by_text("Client Password Updated Successfully")
    expect(SuccessText).to_be_visible(timeout=5000)

    return password

    
