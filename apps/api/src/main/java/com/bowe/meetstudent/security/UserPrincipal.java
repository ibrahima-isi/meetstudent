package com.bowe.meetstudent.security;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.bowe.meetstudent.entities.enums.StaffPermission;
import java.util.Set;
import lombok.Builder;
import lombok.Getter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;

@Getter
@Builder
public class UserPrincipal implements UserDetails {

    private final Integer id;

    private final String username;

    @JsonIgnore
    private final String password;

    private final Collection<? extends GrantedAuthority> authorities;

    /** The user's {@code passwordVersion} at authentication time (null = 0). */
    private final Integer passwordVersion;

    private final String sessionId;

    private final boolean fullStaffAccess;

    @Builder.Default
    private final Set<StaffPermission> staffPermissions = Set.of();

    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    public boolean isAccountNonLocked() {
        return true;
    }

    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    public boolean isEnabled() {
        return UserDetails.super.isEnabled();
    }
}
