package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.SocialIdentity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface SocialIdentityRepository extends JpaRepository<SocialIdentity, Long> {
    @Query("select i.user.id from SocialIdentity i where i.provider = :provider and i.issuer = :issuer and i.subject = :subject")
    Optional<Integer> owner(String provider, String issuer, String subject);

    List<SocialIdentity> findByUserIdOrderByProvider(int userId);
    Optional<SocialIdentity> findByUserIdAndProvider(int userId, String provider);
}
