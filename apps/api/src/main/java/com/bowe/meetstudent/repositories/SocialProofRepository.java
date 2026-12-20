package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.SocialProof;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;
import java.time.Instant;
import java.util.Optional;

public interface SocialProofRepository extends JpaRepository<SocialProof, String> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<SocialProof> findByDigest(String digest);

    @Modifying
    @Query("delete from SocialProof p where p.expiresAt <= :now")
    void deleteExpired(Instant now);
}
