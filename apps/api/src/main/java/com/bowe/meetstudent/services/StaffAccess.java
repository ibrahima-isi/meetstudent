package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.StaffPermission;

import com.bowe.meetstudent.security.UserPrincipal;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.EnumSet;
import java.util.Set;

public final class StaffAccess {
    private StaffAccess() {}

    public static boolean adminRole(Role role) {
        return role != null && ("ROLE_ADMIN".equals(role.getName()) || "ADMIN".equals(role.getName()));
    }

    public static boolean active(UserEntity user) {
        return !user.isStaffDisabled() && user.getStaffInvitation() == null;
    }

    /** Check the authenticated snapshot again under the owner lock. An internal call has no session. */
    static void checkProfileWrite(UserEntity user) {
        if (!adminRole(user.getRole())) return;
        if (!active(user)) throw new AccessDeniedException("Inactive staff account");
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof UserPrincipal principal
                && (!user.getId().equals(principal.getId())
                    || user.getPasswordVersion() != java.util.Objects.requireNonNullElse(principal.getPasswordVersion(), 0))) {
            throw new AccessDeniedException("Staff session changed");
        }
    }

    public static boolean full(UserEntity user) {
        return adminRole(user.getRole()) && user.getStaffPermissions() == null;
    }

    public static Set<StaffPermission> permissions(UserEntity user) {
        if (!adminRole(user.getRole())) return Set.of();
        if (full(user)) return EnumSet.allOf(StaffPermission.class);
        if (user.getStaffPermissions().isEmpty()) return Set.of();
        var result = EnumSet.noneOf(StaffPermission.class);
        try {
            for (String name : user.getStaffPermissions().split(",", -1)) {
                result.add(StaffPermission.valueOf(name));
            }
            for (var grant : result) {
                String module = grant.name().substring(0, grant.name().indexOf('_'));
                if (!result.contains(StaffPermission.valueOf(module + "_VIEW"))) return Set.of();
            }
        } catch (IllegalArgumentException invalidGrant) {
            return Set.of();
        }
        return result;
    }
}
