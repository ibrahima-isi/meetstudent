package com.bowe.meetstudent.security;

import com.auth0.jwt.interfaces.DecodedJWT;
import com.bowe.meetstudent.repositories.UserRepository;
import com.bowe.meetstudent.services.StaffAccess;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public class JwtToPrincipalConverter {
    private final UserRepository users;

    public UserPrincipal convert(DecodedJWT jwt){
        var roles = extractAuthoritiesFromClaim(jwt);
        var version = java.util.Objects.requireNonNullElse(jwt.getClaim("pv").asInt(), 0);
        var builder = UserPrincipal.builder();
        if (roles.stream().anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()))) {
            // Read current grants instead of trusting a cached client snapshot or token claims.
            var user = users.findById(Integer.valueOf(jwt.getSubject()))
                    .filter(u -> u.getPasswordVersion() == version)
                    .filter(u -> StaffAccess.adminRole(u.getRole()) && StaffAccess.active(u))
                    .orElseThrow(() -> new BadCredentialsException("Staff account unavailable"));
            builder.fullStaffAccess(StaffAccess.full(user)).staffPermissions(StaffAccess.permissions(user));
        }
        return builder
                .id(Integer.valueOf(jwt.getSubject()))
                .username(jwt.getClaim("email").asString())
                .password("")
                .passwordVersion(version)
                .sessionId(jwt.getClaim("sid").asString())
                .authorities(roles)
                .build();
    }

    private List<SimpleGrantedAuthority> extractAuthoritiesFromClaim(DecodedJWT jwt){
        var claim = jwt.getClaim("roles");
        if(claim.isNull() || claim.isMissing()) return List.of();
        return claim.asList(String.class).stream()
                .map(SimpleGrantedAuthority::new)
                .toList();
    }
}
