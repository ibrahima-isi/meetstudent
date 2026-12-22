package com.bowe.meetstudent.services;

import com.bowe.meetstudent.dto.StaffDetailsRequest;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.StaffAudit;
import com.bowe.meetstudent.entities.StaffAudit.Action;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.StaffInvitationState;
import com.bowe.meetstudent.entities.enums.StaffPermission;
import com.bowe.meetstudent.entities.enums.UserTokenPurpose;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.security.UserPrincipal;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.EnumSet;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import static com.bowe.meetstudent.entities.enums.StaffPermission.*;

@Service
@RequiredArgsConstructor
@Transactional
public class StaffManagementService {
    private final RoleRepository roles;
    private final UserRepository users;
    private final EntityManager entities;
    private final AddressIssueLock addressLock;
    private final StaffInvitationService invitations;
    private final RefreshTokenService sessions;
    private final UserTokenService tokens;
    private final PasswordEncoder encoder;
    private final Clock clock;

    @Transactional(readOnly = true)
    public List<UserEntity> list(UserPrincipal principal) {
        actor(principal, false, STAFF_VIEW);
        return users.findStaff();
    }

    /** Delivery callbacks run after commit, so read the outcome in a new transaction. */
    @Transactional(readOnly = true)
    public UserEntity afterDelivery(UserPrincipal principal, int id) {
        actor(principal, false, STAFF_VIEW);
        return staff(id, false);
    }

    public int invite(UserPrincipal principal, StaffDetailsRequest request) {
        var role = lockStaffRole();
        var actor = actor(principal, true, STAFF_CREATE, STAFF_GRANT);
        var permissions = grants(actor, request);
        var email = request.email().strip();
        addressLock.acquire(email);
        if (users.existsByEmailIgnoreCase(email)) {
            throw new ConflictException("Cet email est déjà utilisé");
        }
        var target = users.save(UserEntity.builder()
                .role(role).email(email).firstname(request.firstname().strip()).lastname(request.lastname().strip())
                .password(encoder.encode(UUID.randomUUID().toString())).emailVerified(false)
                .staffPermissions(permissions).staffInvitation(StaffInvitationState.PENDING).build());
        invitations.issue(target);
        audit(actor, target, Action.INVITE, null);
        return target.getId();
    }

    public UserEntity edit(UserPrincipal principal, int id, StaffDetailsRequest request) {
        var actor = writer(principal, STAFF_EDIT);
        var target = target(actor, id);
        checkRevision(target, request.revision());
        var before = StaffAudit.snapshot(target);
        var permissions = grants(actor, request);
        if (!Objects.equals(permissions, target.getStaffPermissions())) {
            require(StaffAccess.permissions(actor).contains(STAFF_GRANT));
            target.setStaffPermissions(permissions);
            revoke(target);
        }
        target.setFirstname(request.firstname().strip());
        target.setLastname(request.lastname().strip());
        audit(actor, target, Action.EDIT, before);
        return target;
    }

    public UserEntity setEnabled(UserPrincipal principal, int id, boolean enabled, int revision) {
        var actor = writer(principal, STAFF_DEACTIVATE);
        var target = target(actor, id);
        checkRevision(target, revision);
        if (target.isStaffDisabled() == enabled) {
            target.setStaffDisabled(!enabled);
            if (!enabled) revoke(target);
            audit(actor, target, enabled ? Action.ENABLE : Action.DISABLE, StaffAudit.snapshot(target));
        }
        return target;
    }

    public void resend(UserPrincipal principal, int id) {
        var actor = writer(principal, STAFF_RESEND);
        var target = target(actor, id);
        if (target.isStaffDisabled() || target.getStaffInvitation() == null) {
            throw new ConflictException("Aucune invitation à renvoyer");
        }
        invitations.issue(target);
        audit(actor, target, Action.RESEND, StaffAudit.snapshot(target));
    }

    private static void checkRevision(UserEntity target, Integer revision) {
        if (revision == null) {
            throw new FieldValidationException("revision", "Version du compte requise");
        }
        if (target.getStaffRevision() != revision) {
            throw new ConflictException("Le compte a été modifié. Rechargez les droits actuels.");
        }
    }

    private void revoke(UserEntity target) {
        target.setPasswordVersion(Math.incrementExact(target.getPasswordVersion()));
        sessions.deleteByUserId(target.getId());
        for (var purpose : UserTokenPurpose.values()) tokens.consumeOutstanding(target.getId(), purpose);
        if (target.getStaffInvitation() != null) target.setStaffInvitation(StaffInvitationState.FAILED);
    }

    private void audit(UserEntity actor, UserEntity target, Action action, String before) {
        if (action != Action.INVITE) {
            target.setStaffRevision(Math.incrementExact(target.getStaffRevision()));
        }
        entities.persist(new StaffAudit(clock.instant(), actor.getId(), target, action, before));
    }

    /** Serialize all staff changes across API instances before taking actor and target locks. */
    private Role lockStaffRole() {
        return roles.findFirstByNameOrderByIdAsc("ROLE_ADMIN")
                .or(() -> roles.findFirstByNameOrderByIdAsc("ADMIN")).orElseThrow(StaffManagementService::denied);
    }

    private UserEntity writer(UserPrincipal principal, StaffPermission action) {
        lockStaffRole();
        return actor(principal, true, action);
    }

    private UserEntity actor(UserPrincipal principal, boolean lock, StaffPermission... required) {
        var actor = current(principal.getId(), lock).orElseThrow(StaffManagementService::denied);
        require(StaffAccess.active(actor)
                && actor.getPasswordVersion() == Objects.requireNonNullElse(principal.getPasswordVersion(), 0)
                && StaffAccess.permissions(actor).containsAll(List.of(required)));
        return actor;
    }

    private java.util.Optional<UserEntity> current(int id, boolean lock) {
        var user = lock ? users.findByIdForUpdate(id) : users.findById(id);
        // Authentication or a previous transaction in this request may have cached an older row.
        user.ifPresent(entities::refresh);
        return user;
    }

    private UserEntity staff(int id, boolean lock) {
        return current(id, lock).filter(user -> StaffAccess.adminRole(user.getRole()))
                .orElseThrow(() -> new ResourceNotFoundException("Staff account not found"));
    }

    private UserEntity target(UserEntity actor, int id) {
        require(actor.getId() != id);
        var target = staff(id, true);
        // A full account can change only while a distinct, active full administrator remains locked.
        require(StaffAccess.full(actor) || (!StaffAccess.full(target)
                && StaffAccess.permissions(actor).containsAll(StaffAccess.permissions(target))));
        return target;
    }

    private static String grants(UserEntity actor, StaffDetailsRequest request) {
        if (request.fullAccess()) {
            require(StaffAccess.full(actor));
            if (!request.permissions().isEmpty()) throw invalidGrants();
            return null;
        }
        var permissions = EnumSet.noneOf(StaffPermission.class);
        try {
            for (var name : request.permissions()) {
                permissions.add(StaffPermission.valueOf(name));
                var module = name.substring(0, name.indexOf('_'));
                if (!request.permissions().contains(module + "_VIEW")) throw invalidGrants();
            }
        } catch (IllegalArgumentException e) {
            throw invalidGrants();
        }
        require(StaffAccess.permissions(actor).containsAll(permissions));
        return permissions.stream().map(Enum::name).collect(Collectors.joining(","));
    }

    private static FieldValidationException invalidGrants() {
        return new FieldValidationException("permissions", "Vérifiez les droits et les accès en lecture");
    }

    private static void require(boolean permitted) {
        if (!permitted) throw denied();
    }

    private static AccessDeniedException denied() {
        return new AccessDeniedException("Accès refusé");
    }
}
