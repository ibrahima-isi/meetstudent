package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.dto.validation.OnCreate;
import com.bowe.meetstudent.dto.validation.StrictIntegerDeserializer;
import com.bowe.meetstudent.dto.validation.SafeName;
import com.bowe.meetstudent.dto.validation.StrictBooleanDeserializer;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.Set;

/** Only invitations use the address. Existing staff change their own email through verification. */
public record StaffDetailsRequest(
        @JsonDeserialize(using = StrictIntegerDeserializer.class) Integer revision,
        @NotBlank @Size(max = 100) @SafeName String firstname,
        @NotBlank @Size(max = 50) @SafeName String lastname,
        @NotBlank(groups = OnCreate.class) @Email @Size(max = 255) @SafeName String email,
        @NotNull @JsonDeserialize(using = StrictBooleanDeserializer.class) Boolean fullAccess,
        @NotNull Set<@NotBlank String> permissions) {}
