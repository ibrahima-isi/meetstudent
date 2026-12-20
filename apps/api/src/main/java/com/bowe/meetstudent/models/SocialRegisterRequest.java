package com.bowe.meetstudent.models;

import com.bowe.meetstudent.dto.validation.MaxUtf8Bytes;
import com.bowe.meetstudent.dto.validation.SafeName;
import jakarta.validation.constraints.*;

public record SocialRegisterRequest(
        @NotBlank @Size(max = 64) String proof,
        @NotBlank @SafeName @Size(max = 100) String firstname,
        @NotBlank @SafeName @Size(max = 50) String lastname,
        @NotBlank @Email @Size(max = 255) String email,
        @NotBlank String role,
        @Size(max = 100) String qualification,
        @Size(min = 8) @MaxUtf8Bytes(72) String password,
        @MaxUtf8Bytes(72) String confirmedPassword,
        @Pattern(regexp = "fr|en") String lang,
        @NotNull @AssertTrue Boolean termsAccepted
) {}
