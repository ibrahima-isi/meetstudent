package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.models.LoginResponse;
import com.bowe.meetstudent.models.SocialRegisterRequest;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.OidcClient;
import com.bowe.meetstudent.services.SocialAccountService;
import com.bowe.meetstudent.services.SocialLoginService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/auth/social")
public class SocialAuthController {
    private final SocialLoginService login;
    private final SocialAccountService accounts;
    private final OidcClient client;

    public record StartRequest(@NotBlank String provider, @NotBlank String lang,
                               @NotNull @Pattern(regexp = "login|link|reauth") String purpose) {}
    public record ExchangeRequest(@NotBlank String provider, @NotBlank @Size(max = 64) String state,
                                  @NotBlank @Size(max = 64) String verifier, @NotBlank @Size(max = 8192) String code) {}
    public record LinkRequest(@NotBlank @Size(max = 64) String proof, @NotBlank String currentPassword) {}
    public record UnlinkRequest(@NotBlank String provider, @NotBlank String currentPassword) {}

    @GetMapping("/providers")
    public List<String> providers() {
        return client.providers();
    }

    @PostMapping("/start")
    public SocialLoginService.Start start(@Valid @RequestBody StartRequest request,
                                          @AuthenticationPrincipal UserPrincipal user) {
        return login.start(request.provider(), request.lang(), request.purpose(), user);
    }

    @PostMapping("/exchange")
    public SocialLoginService.Result exchange(@Valid @RequestBody ExchangeRequest request,
                                              @AuthenticationPrincipal UserPrincipal user) {
        return login.exchange(request.provider(), request.state(), request.verifier(), request.code(), user);
    }

    @PostMapping("/register")
    public LoginResponse register(@Valid @RequestBody SocialRegisterRequest request) {
        return login.register(request);
    }

    @GetMapping("/methods")
    public SocialAccountService.Methods methods(@AuthenticationPrincipal UserPrincipal user) {
        return accounts.methods(user.getId());
    }

    @PostMapping("/link")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void link(@Valid @RequestBody LinkRequest request, @AuthenticationPrincipal UserPrincipal user) {
        login.link(user, request.proof(), request.currentPassword());
    }

    @PostMapping("/unlink")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unlink(@Valid @RequestBody UnlinkRequest request, @AuthenticationPrincipal UserPrincipal user) {
        accounts.unlink(user.getId(), request.provider(), request.currentPassword());
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Void> invalidFlow(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).build();
    }
}
