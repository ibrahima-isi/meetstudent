package com.bowe.meetstudent.security;

import com.bowe.meetstudent.services.StaffAccess;
import com.bowe.meetstudent.services.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public class CustomUserDetailsService implements UserDetailsService {
    private final UserService userService;

    @Override
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        var user = userService.getUserByEmail(username)
                .filter(StaffAccess::active)
                .filter(account -> account.getPassword() != null)
                .orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));

        String roleName = user.getRole().getName();
        if (!roleName.startsWith("ROLE_")) {
            roleName = "ROLE_" + roleName;
        }

        return UserPrincipal.builder()
                .id(user.getId())
                .username(user.getEmail())
                .authorities(List.of(new SimpleGrantedAuthority(roleName)))
                .password(user.getPassword())
                .passwordVersion(user.getPasswordVersion())
                .build();
    }
}
