package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SchoolRepository extends JpaRepository<School, Integer> {

    List<School> findAllBy(Pageable pageable);

    // Fetch one bag at a time, after pagination, to avoid a Cartesian product and in-memory paging.
    @Query("select s from School s left join fetch s.tags where s.id in :ids")
    List<School> fetchTags(@Param("ids") List<Integer> ids);

    @Query("select s from School s left join fetch s.programs where s.id in :ids")
    List<School> fetchPrograms(@Param("ids") List<Integer> ids);

    @Query("select p from Program p left join fetch p.courses where p.school.id in :ids")
    List<Program> fetchCourses(@Param("ids") List<Integer> ids);

    interface SchoolAverage {
        Integer getSchoolId();
        Double getAverageRate();
    }

    @Query("select r.school.id as schoolId, avg(r.note) as averageRate from SchoolRate r " +
            "where r.school.id in :ids group by r.school.id")
    List<SchoolAverage> averages(@Param("ids") List<Integer> ids);

    Optional<School> findByNameIgnoreCase(String name);

    /** Wishlist links are owned by the user side, so the school side must clear them itself (the FK has no cascade). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM user_wishlist WHERE school_id = :schoolId", nativeQuery = true)
    void deleteWishlistLinks(@Param("schoolId") Integer schoolId);

    List<School> findSchoolByNameContainingIgnoreCase(String name, Pageable pageable);
    long countByNameContainingIgnoreCase(String name);

    List<School> findSchoolByAddress_City(String city, Pageable pageable);
    long countByAddress_City(String city);

    List<School> findSchoolByAddress_Country(String country, Pageable pageable);
    long countByAddress_Country(String country);

    String SEARCH = "FROM School s " +
           "LEFT JOIN s.programs p " +
           "LEFT JOIN s.tags t " +
           "WHERE (:city = '' OR LOWER(s.address.city) = LOWER(CAST(:city AS text))) " +
           "AND (:country = '' OR LOWER(s.address.country) = LOWER(CAST(:country AS text))) " +
           "AND (:programName = '' OR LOWER(p.name) LIKE LOWER(CONCAT('%', CAST(:programName AS text), '%'))) " +
           "AND (:tagName = '' OR LOWER(t.name) = LOWER(CAST(:tagName AS text)))";

    @Query("SELECT DISTINCT s " + SEARCH)
    List<School> searchSchools(
            @Param("city") String city, 
            @Param("country") String country, 
            @Param("programName") String programName, 
            @Param("tagName") String tagName,
            Pageable pageable);

    @Query("SELECT COUNT(DISTINCT s.id) " + SEARCH)
    long countMatchingSchools(@Param("city") String city,
                              @Param("country") String country,
                              @Param("programName") String programName,
                              @Param("tagName") String tagName);

    interface RankedSchool {
        School getSchool();
        Double getAverageRate();
    }

    String RANKING = "SELECT s as school, AVG(r.note) as averageRate FROM School s " +
            "LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) ";

    @Query(RANKING + "DESC NULLS LAST")
    List<RankedSchool> findAllByOrderByAverageRateDesc(Pageable pageable);

    @Query(RANKING + "ASC NULLS LAST")
    List<RankedSchool> findAllByOrderByAverageRateAsc(Pageable pageable);
}
