package com.bowe.meetstudent.entities;

import jakarta.persistence.*;
import lombok.*;
import java.time.Instant;

/** A short-lived grant. Only its digest is stored. No provider access or refresh token is retained. */
@Entity
@Table(name = "social_proofs")
@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SocialProof {
    @Id private String digest;
    private String purpose;
    private Integer userId;
    private Integer passwordVersion;
    private String sessionId;
    private String provider;
    private String issuer;
    private String subject;
    private String email;
    private Instant expiresAt;
}
