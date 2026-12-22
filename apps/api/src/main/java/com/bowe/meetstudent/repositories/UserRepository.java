package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/**
 * UserRepository handle the DB part of the UserEntity
 */
@Repository
public interface UserRepository extends JpaRepository<UserEntity, Integer> {
    @Query("select u from UserEntity u join fetch u.role r where r.name in ('ROLE_ADMIN', 'ADMIN') order by u.id")
    List<UserEntity> findStaff();

    Optional<UserEntity> findByBootstrapAdminTrue();

    boolean existsByRole(com.bowe.meetstudent.entities.Role role);

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from UserEntity u where u.id = :id")
    Optional<UserEntity> findByIdForUpdate(@Param("id") Integer id);

    @Query("select u.passwordVersion from UserEntity u where u.id = :id")
    Optional<Integer> findPasswordVersionById(@Param("id") Integer id);

    /** Current approval status of an Expert, read live; empty for any user who is not an Expert (or unknown). */
    @Query("select u.expertStatus from UserEntity u where u.id = :id and u.role.name = 'ROLE_EXPERT'")
    Optional<ExpertStatus> findExpertStatusById(@Param("id") Integer id);

    /** Admin queue: Experts only, optionally of one status. The caller fixes the sort. */
    @Query(value = "select u from UserEntity u join fetch u.role r where r.name = 'ROLE_EXPERT'",
            countQuery = "select count(u) from UserEntity u where u.role.name = 'ROLE_EXPERT'")
    Page<UserEntity> findExperts(Pageable pageable);

    @Query(value = "select u from UserEntity u join fetch u.role r where r.name = 'ROLE_EXPERT' and u.expertStatus = :status",
            countQuery = "select count(u) from UserEntity u where u.role.name = 'ROLE_EXPERT' and u.expertStatus = :status")
    Page<UserEntity> findExpertsByStatus(@Param("status") ExpertStatus status, Pageable pageable);

    Optional<UserEntity> findByEmailIgnoreCase(String email);
    List<UserEntity> findByRole(Role role);
    List<UserEntity> findAllByPassword(String password);

    boolean existsByEmailIgnoreCase(String email);

    boolean existsByEmailIgnoreCaseAndIdNot(String email, Integer id);

    /** Targeted write: does not flush a whole loaded row, so it cannot overwrite a concurrent profile update. */
    @Modifying
    @Query("update UserEntity u set u.emailVerified = true where u.id = :id and lower(u.email) = lower(:email)")
    int markEmailVerified(@Param("id") Integer id, @Param("email") String email);

    /** Atomically confirms the new address and revokes credentials, without overwriting profile fields. */
    @Modifying
    @Query("update UserEntity u set u.email = :email, u.emailVerified = true, "
            + "u.staffRevision = u.staffRevision + 1, u.passwordVersion = u.passwordVersion + 1 where u.id = :id")
    int changeEmailAndRevokeSessions(@Param("id") Integer id, @Param("email") String email);

    /**
     * Every user whose address matches ignoring case, oldest first. A list, not an Optional: legacy data may
     * hold case-variant duplicates and a throwing lookup would turn into a 500 that reveals the address exists.
     */
    List<UserEntity> findAllByEmailIgnoreCaseOrderByIdAsc(String email);

    @Modifying
    @Query("update SocialIdentity i set i.suspended = true where i.user.id = :id")
    void suspendSocialLogins(@Param("id") Integer id);

    /** Atomically changes the password and invalidates every credential bound to the previous version. */
    @Modifying
    @Query("update UserEntity u set u.password = :password, u.passwordVersion = u.passwordVersion + 1 where u.id = :id")
    int updatePasswordAndRevokeSessions(@Param("id") Integer id, @Param("password") String password);
}
