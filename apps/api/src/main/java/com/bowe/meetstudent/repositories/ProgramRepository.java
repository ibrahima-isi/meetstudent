package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.dto.ProgramLevelCount;
import com.bowe.meetstudent.dto.RankedProgram;
import com.bowe.meetstudent.entities.Program;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ProgramRepository extends JpaRepository<Program, Integer> {

    boolean existsByCodeIgnoreCase(String code);
    boolean existsByCodeIgnoreCaseAndIdNot(String code, Integer id);

    @Query("SELECT DISTINCT p FROM Program p JOIN p.programAccreditations pa JOIN pa.accreditation a WHERE (:accreditationCode = '' OR LOWER(a.code) LIKE LOWER(CONCAT('%', CAST(:accreditationCode AS text), '%')))")
    List<Program> findProgramByProgramAccreditationsContainingIgnoreCase (@Param("accreditationCode") String accreditationCode);

    /** Wishlist links are owned by the user side, so the program side must clear them itself (H2 has no Flyway cascade). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM user_program_wishlist WHERE program_id = :programId", nativeQuery = true)
    void deleteWishlistLinks(@Param("programId") Integer programId);

    // Campusen titles may end in " — <institution>". The school does not define the subject.
    String SUBJECT_TITLE = "case when :#{#term.topicPattern()} <> '' and locate(' — ', p.name) > 0 " +
            "then substring(p.name, 1, locate(' — ', p.name) - 1) else p.name end";
    String PROGRAM_NAME = CatalogueTerm.FOLD_PREFIX + SUBJECT_TITLE + CatalogueTerm.FOLD_SUFFIX;
    String MATCH = "(:#{#term.text} = '' OR locate(:#{#term.text}, " + PROGRAM_NAME + ") > 0 " +
            "OR (:#{#term.topicPattern()} <> '' AND function('regexp_like', " + PROGRAM_NAME +
            ", :#{#term.topicPattern()}) = true))";

    @Query("SELECT p FROM Program p WHERE " + MATCH)
    Page<Program> findByTerm(@Param("term") CatalogueTerm term, Pageable pageable);

    @Query("SELECT p FROM Program p WHERE p.level = :level AND " + MATCH)
    Page<Program> searchByLevel(@Param("level") String level, @Param("term") CatalogueTerm term, Pageable pageable);

    @Query("SELECT new com.bowe.meetstudent.dto.ProgramLevelCount(p.level, count(p)) FROM Program p " +
            "WHERE p.level IS NOT NULL AND " + MATCH + " GROUP BY p.level ORDER BY p.level")
    List<ProgramLevelCount> countByLevel(@Param("term") CatalogueTerm term);

    @Query(value = """
            SELECT new com.bowe.meetstudent.dto.RankedProgram(p, COUNT(r.note), AVG(r.note))
            FROM Program p LEFT JOIN p.programRates r
            GROUP BY p.id
            ORDER BY COUNT(r.note) DESC, AVG(r.note) DESC NULLS LAST
            """, countQuery = "SELECT COUNT(p) FROM Program p")
    Page<RankedProgram> findRankedPrograms(Pageable pageable);

    @Query("SELECT p FROM Program p LEFT JOIN p.programRates r GROUP BY p.id ORDER BY AVG(r.note) ASC NULLS LAST")
    Page<Program> findAllByOrderByAverageRateAsc(Pageable pageable);
}
