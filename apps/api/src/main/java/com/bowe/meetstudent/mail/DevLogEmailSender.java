package com.bowe.meetstudent.mail;

import lombok.extern.slf4j.Slf4j;

/**
 * Local development only: writes the whole message, link included, to the log so the flows can be
 * exercised without an SMTP server. Nothing is delivered, so it answers {@link SendOutcome#LOGGED}, never SENT. {@link MailConfig} refuses to start with it under the prod profile.
 */
@Slf4j
public class DevLogEmailSender implements EmailSender {

    @Override
    public SendOutcome send(EmailMessage message) {
        if (message.type() == EmailType.CONTACT_MESSAGE || message.type() == EmailType.EMAIL_CHANGED
                || message.type() == EmailType.STAFF_INVITATION || message.type() == EmailType.STAFF_PASSWORD_RESET
                || message.type() == EmailType.STAFF_EMAIL_CHANGE) {
            // Keep visitor messages, previous addresses and staff credentials out of local logs.
            log.info("DEV EMAIL {} (content not logged)", message.type());
            return SendOutcome.LOGGED;
        }
        // Line breaks (e.g. from a first name) must not be able to forge extra log lines.
        log.info("DEV EMAIL {} for user {} to {} | {} | {}", message.type(), message.userId(), message.to(),
                message.subject(), oneLine(message.text()));
        return SendOutcome.LOGGED;
    }

    private static String oneLine(String value) {
        return value == null ? "" : value.replaceAll("[\\r\\n]+", " / ");
    }

    @Override
    public boolean isEnabled() {
        return true;
    }
}
