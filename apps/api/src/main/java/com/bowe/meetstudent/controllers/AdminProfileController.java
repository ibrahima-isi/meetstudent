package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.validation.MaxUtf8Bytes;
import com.bowe.meetstudent.dto.validation.SafeName;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.UserService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

/** Staff self-service. Identity comes exclusively from the authenticated session. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/admin/profile")
public class AdminProfileController {
    private final UserService users;
    private final PasswordEncoder encoder;

    public record Profile(Integer id, String firstname, String lastname, String email) {
        static Profile of(UserEntity user) {
            return new Profile(user.getId(), user.getFirstname(), user.getLastname(), user.getEmail());
        }
    }

    public record Names(@NotBlank @Size(max = 100) @SafeName String firstname,
                        @NotBlank @Size(max = 50) @SafeName String lastname) {}

    @Getter
    public static class PasswordChange {
        @NotBlank @MaxUtf8Bytes(72)
        private String currentPassword;
        @NotBlank @Pattern(regexp = "^.{8,}$", message = "Le mot de passe doit contenir au moins 8 caractères")
        @MaxUtf8Bytes(72)
        private String newPassword;
        @NotBlank @MaxUtf8Bytes(72)
        private String confirmPassword;
    }

    @GetMapping
    public Profile get(@AuthenticationPrincipal UserPrincipal principal) {
        return users.getUserById(principal.getId()).map(Profile::of)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    @PatchMapping
    public Profile update(@AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody Names names) {
        var changes = UserEntity.builder().firstname(names.firstname().strip()).lastname(names.lastname().strip()).build();
        return Profile.of(users.patch(principal.getId(), changes, encoder));
    }

    @PutMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@AuthenticationPrincipal UserPrincipal principal, @Valid @RequestBody PasswordChange request) {
        users.changeStaffPassword(principal.getId(), request.getCurrentPassword(), request.getNewPassword(),
                request.getConfirmPassword(), encoder);
    }
}
