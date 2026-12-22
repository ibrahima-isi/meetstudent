package com.bowe.meetstudent.mail;

import com.bowe.meetstudent.services.StaffInvitationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Run after commit, synchronously so the management response can report a delivery failure. */
@Component
@RequiredArgsConstructor
@Slf4j
public class StaffInvitationListener {
    private final StaffInvitationService invitations;
    private final EmailSender sender;
    private final MailProperties properties;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void deliver(StaffInvitationRequested event) {
        try {
            if (sender.isEnabled() && sender.send(EmailTemplates.staffInvitation(event, properties)) == SendOutcome.SENT) {
                return;
            }
        } catch (RuntimeException ex) {
            log.warn("Staff invitation delivery failed userId={} cause={}", event.userId(), ex.getClass().getSimpleName());
        }
        invitations.deliveryFailed(event.userId(), event.token());
    }
}
