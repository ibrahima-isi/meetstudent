package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.StaffInvitationState;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.mail.MailProperties;
import com.bowe.meetstudent.mail.StaffInvitationRequested;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.repositories.UserTokenRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;

@Service
@RequiredArgsConstructor
public class StaffInvitationService {
    private final UserTokenService links;
    private final UserRepository users;
    private final UserTokenRepository tokens;
    private final ApplicationEventPublisher events;
    private final MailProperties properties;
    private final Clock clock;

    /** Called with the new or locked staff account inside the authorized management transaction. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void issue(UserEntity target) {
        if (!StaffAccess.adminRole(target.getRole()) || target.isStaffDisabled() || target.getStaffInvitation() == null) {
            throw new ConflictException("This account cannot be invited");
        }
        target.setStaffInvitation(StaffInvitationState.PENDING);
        var raw = links.issue(target, UserTokenPurpose.STAFF_INVITATION,
                Duration.ofMinutes(properties.getTokens().getResetTtlMinutes()));
        events.publishEvent(new StaffInvitationRequested(target.getId(), target.getEmail(), raw));
    }

    /** A late SMTP failure must never undo acceptance, disablement or a later resend. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void deliveryFailed(Integer id, String raw) {
        var user = users.findByIdForUpdate(id).orElse(null);
        if (user == null || user.isStaffDisabled() || user.getStaffInvitation() != StaffInvitationState.PENDING) {
            return;
        }
        var link = tokens.findByTokenHash(UserTokenService.hash(raw))
                .filter(token -> token.getPurpose() == UserTokenPurpose.STAFF_INVITATION)
                .filter(token -> token.getUser() != null && id.equals(token.getUser().getId()))
                .filter(token -> token.getEmail().equalsIgnoreCase(user.getEmail()))
                .orElse(null);
        if (link != null && tokens.consumeIfOpen(link.getId(), clock.instant()) == 1) {
            user.setStaffInvitation(StaffInvitationState.FAILED);
        }
    }
}
