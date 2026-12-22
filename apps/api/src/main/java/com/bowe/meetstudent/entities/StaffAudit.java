package com.bowe.meetstudent.entities;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.Immutable;

import java.time.Instant;

/** Permission snapshots distinguish full access, no grants (empty) and no prior account (null). */
@Entity
@Immutable
@Table(name = "staff_audit")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class StaffAudit {
    public enum Action { INVITE, EDIT, DISABLE, ENABLE, RESEND }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private Instant changedAt;
    @Column(nullable = false)
    private Integer actorId;
    @Column(nullable = false)
    private Integer targetId;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Action action;
    @Column(length = 1024)
    private String beforePermissions;
    @Column(nullable = false, length = 1024)
    private String afterPermissions;

    public StaffAudit(Instant changedAt, Integer actorId, UserEntity target, Action action, String beforePermissions) {
        this.changedAt = changedAt;
        this.actorId = actorId;
        this.targetId = target.getId();
        this.action = action;
        this.beforePermissions = beforePermissions;
        this.afterPermissions = snapshot(target);
    }

    public static String snapshot(UserEntity user) {
        return user.getStaffPermissions() == null ? "FULL" : user.getStaffPermissions();
    }
}
