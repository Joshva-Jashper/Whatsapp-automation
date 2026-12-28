from whatsapp_pipe import WhatsAppSender
import time
from datetime import datetime
from zoneinfo import ZoneInfo
WaitTime = 30*60  # 30 mins wait.
IST = ZoneInfo("Asia/Kolkata")

with WhatsAppSender('Your exact group name') as sender:
    #you need to add your exact group here to send the message
    while True:
        if datetime.now(IST).weekday() != 6:
        message = Get_Message_from_Website()
        sender.send(message)
    time.sleep(WaitTime)    
        
