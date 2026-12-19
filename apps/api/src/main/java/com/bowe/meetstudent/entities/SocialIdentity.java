package com.bowe.meetstudent.entities;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

@Entity
@Table(name = "social_identities", uniqueConstraints = {
        @UniqueConstraint(name = "uq_social_identity", columnNames = {"provider", "issuer", "subject"}),
        @UniqueConstraint(name = "uq_social_account_provider", columnNames = {"user_id", "provider"})
})
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class SocialIdentity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false, fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private UserEntity user;

    @Column(nullable = false, length = 16)
    private String provider;

    @Column(nullable = false)
    private String issuer;

    @Column(nullable = false)
    private String subject;

    @Column(nullable = false)
    private boolean suspended;

    public SocialIdentity(UserEntity user, String provider, String issuer, String subject) {
        this.user = user;
        this.provider = provider;
        this.issuer = issuer;
        this.subject = subject;
    }

    public void reactivate() {
        suspended = false;
    }
}
