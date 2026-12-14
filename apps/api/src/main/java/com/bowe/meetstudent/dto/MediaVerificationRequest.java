package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.entities.enums.VerificationStatus;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MediaVerificationRequest {

    @Schema(type = "string", allowableValues = {"VERIFIED", "REJECTED"})
    @NotNull(message = "Status must be VERIFIED or REJECTED.")
    private VerificationStatus status;

    @Size(max = 500, message = "Le motif ne peut dépasser 500 caractères")
    private String reason;

    // Jackson would treat numbers (including quoted numbers) as enum ordinals.
    @JsonSetter("status")
    void readStatus(JsonNode value) {
        status = switch (value == null ? "" : value.asText()) {
            case "VERIFIED" -> VerificationStatus.VERIFIED;
            case "REJECTED" -> VerificationStatus.REJECTED;
            default -> null;
        };
    }
}
