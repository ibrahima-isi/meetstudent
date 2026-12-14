package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.enums.MediaCategory;
import com.bowe.meetstudent.entities.enums.MediaVisibility;
import com.bowe.meetstudent.entities.enums.VerificationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface MediaRepository extends JpaRepository<Media, Integer> {

    // Only school ids are bound, irrespective of the number of programs, courses and images.
    @Query("""
            select m from Media m where m.id in (
                select s.logoMediaId from School s where s.id in :ids
                union all select s.coverMediaId from School s where s.id in :ids
                union all select p.photoMediaId from Program p where p.school.id in :ids
                union all select c.photoMediaId from Course c where c.program.school.id in :ids
            )
            """)
    List<Media> catalogueImages(@Param("ids") List<Integer> ids);

    Optional<Media> findByOwnerIdAndIdempotencyKey(Integer ownerId, String idempotencyKey);

    List<Media> findByOwnerId(Integer ownerId);

    List<Media> findByOwnerIdAndCategory(Integer ownerId, MediaCategory category);

    long countByOwnerIdAndCategoryIn(Integer ownerId, Collection<MediaCategory> categories);

    @Query("SELECT COALESCE(SUM(m.sizeBytes), 0L) FROM Media m WHERE m.ownerId = :ownerId AND m.category IN :categories")
    long sumSizeBytesByOwnerIdAndCategoryIn(@Param("ownerId") Integer ownerId,
                                            @Param("categories") Collection<MediaCategory> categories);

    Page<Media> findByVerificationStatus(VerificationStatus status, Pageable pageable);

    /**
     * Legacy media of the given visibility whose storage key is not yet under the
     * private prefix — used by {@code MediaMigrationRunner} to relocate pre-existing files.
     */
    @Query("SELECT m FROM Media m WHERE m.visibility = :visibility AND m.storageKey NOT LIKE CONCAT(:prefix, '%')")
    List<Media> findByVisibilityAndStorageKeyNotStartingWith(@Param("visibility") MediaVisibility visibility,
                                                             @Param("prefix") String prefix);
}
