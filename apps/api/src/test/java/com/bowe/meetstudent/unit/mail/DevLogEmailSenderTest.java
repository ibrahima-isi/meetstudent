package com.bowe.meetstudent.unit.mail;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.bowe.meetstudent.mail.DevLogEmailSender;
import com.bowe.meetstudent.mail.EmailMessage;
import com.bowe.meetstudent.mail.EmailType;
import com.bowe.meetstudent.mail.SendOutcome;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.slf4j.LoggerFactory;

import static org.assertj.core.api.Assertions.assertThat;

class DevLogEmailSenderTest {

    @Test
    void itNeverClaimsADeliveryButReportsThatTheMailWasOnlyLogged() {
        var sender = new DevLogEmailSender();
        assertThat(sender.send(new EmailMessage(EmailType.PASSWORD_RESET, 1, "a@example.com", "s", "t", "<p/>")))
                .isEqualTo(SendOutcome.LOGGED);
        assertThat(sender.send(new EmailMessage(EmailType.CONTACT_MESSAGE, null, "inbox@example.com", "s", "t", "<p/>", "v@example.org")))
                .isEqualTo(SendOutcome.LOGGED);
        assertThat(SendOutcome.LOGGED.isTransient()).isFalse();
    }

    @Test
    void contactMessagesAndPreviousAddressesAreNeverWrittenToTheLog() {
        var logger = (Logger) LoggerFactory.getLogger(DevLogEmailSender.class);
        var logs = new ListAppender<ILoggingEvent>();
        logs.start();
        logger.addAppender(logs);
        try {
            new DevLogEmailSender().send(new EmailMessage(EmailType.CONTACT_MESSAGE, null, "inbox@example.com",
                    "[Contact] private subject", "from visitor@example.org: private body", "<p/>", "visitor@example.org"));
            new DevLogEmailSender().send(new EmailMessage(EmailType.EMAIL_CHANGED, 2, "previous@example.com",
                    "Change notice", "Security notice", "<p/>"));
            var all = logs.list.stream().map(ILoggingEvent::getFormattedMessage).reduce("", String::concat);
            assertThat(all).contains("CONTACT_MESSAGE", "EMAIL_CHANGED")
                    .doesNotContain("previous@example.com")
                    .doesNotContain("visitor@example.org").doesNotContain("private body").doesNotContain("private subject");
        } finally {
            logger.detachAppender(logs);
        }
    }

    @ParameterizedTest
    @EnumSource(value = EmailType.class, names = {"STAFF_INVITATION", "STAFF_PASSWORD_RESET", "STAFF_EMAIL_CHANGE"})
    void staffActionLinksAreNeverAvailableInDevelopmentLogs(EmailType type) {
        var logger = (Logger) LoggerFactory.getLogger(DevLogEmailSender.class);
        var logs = new ListAppender<ILoggingEvent>();
        logs.start();
        logger.addAppender(logs);
        try {
            var message = new EmailMessage(type, 3, "staff@example.test", "Private", "#token=secret", "<p/>");
            assertThat(new DevLogEmailSender().send(message)).isEqualTo(SendOutcome.LOGGED);
            assertThat(logs.list).singleElement().satisfies(event -> assertThat(event.getFormattedMessage())
                    .contains(type.name()).doesNotContain("staff@example.test", "Private", "secret", "#token="));
        } finally {
            logger.detachAppender(logs);
        }
    }

    @Test
    void lineBreaksInTheBodyCannotForgeLogLines() {
        var logger = (Logger) LoggerFactory.getLogger(DevLogEmailSender.class);
        var logs = new ListAppender<ILoggingEvent>();
        logs.start();
        logger.addAppender(logs);
        try {
            new DevLogEmailSender().send(new EmailMessage(EmailType.PASSWORD_RESET, 1, "a@example.com", "s",
                    "Bonjour Awa\r\n2026-01-01 INFO forged line\nhttps://app.example.com/fr/reset-password#token=t", "<p/>"));
            assertThat(logs.list).hasSize(1);
            var msg = logs.list.get(0).getFormattedMessage();
            assertThat(msg).doesNotContain("\n").doesNotContain("\r");
            assertThat(msg).contains("#token=t").contains("forged line");
        } finally {
            logger.detachAppender(logs);
        }
    }
}
