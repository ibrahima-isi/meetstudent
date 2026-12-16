package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.School;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import org.springframework.data.repository.query.Param;

@Repository
public interface SchoolRepository extends JpaRepository<School, Integer> {

    String CITY_ACCENTS = "àâäçéèêëîïôöùûüÿ";
    String CITY_LETTERS = "aaaceeeeiioouuuy";
    String CITY_KEY = "translate(lower(trim(s.address.city)), '" + CITY_ACCENTS + "', '" + CITY_LETTERS + "')";

    interface CityLabel {
        String getCityKey();
        String getLabel();
    }

    @Query("SELECT DISTINCT " + CITY_KEY + " AS cityKey, TRIM(s.address.city) AS label " +
           "FROM School s WHERE TRIM(s.address.city) <> '' ORDER BY label")
    List<CityLabel> findCityLabels();

    Optional<School> findByNameIgnoreCase(String name);

    /** Wishlist links are owned by the user side, so the school side must clear them itself (the FK has no cascade). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM user_wishlist WHERE school_id = :schoolId", nativeQuery = true)
    void deleteWishlistLinks(@Param("schoolId") Integer schoolId);

    Page<School> findSchoolByNameContainingIgnoreCase(String name, Pageable pageable);

    Page<School> findSchoolByAddress_City(String city, Pageable pageable);

    Page<School> findSchoolByAddress_Country(String country, Pageable pageable);

    @Query("SELECT DISTINCT s FROM School s " +
           "LEFT JOIN s.programs p " +
           "LEFT JOIN s.tags t " +
           "WHERE (:city = '' OR " + CITY_KEY + " = translate(lower(:city), '" + CITY_ACCENTS + "', '" + CITY_LETTERS + "')) " +
           "AND (:country = '' OR LOWER(s.address.country) = LOWER(CAST(:country AS text))) " +
           "AND (:programName = '' OR LOWER(p.name) LIKE LOWER(CONCAT('%', CAST(:programName AS text), '%'))) " +
           "AND (:tagName = '' OR LOWER(t.name) = LOWER(CAST(:tagName AS text))) " +
           "AND (:name = '' OR LOCATE(LOWER(:name), LOWER(s.name)) > 0) " +
           "AND (:status = '' OR EXISTS (SELECT 1 FROM School tagged JOIN tagged.tags st " +
           "WHERE tagged.id = s.id AND LOWER(TRIM(st.name)) IN (LOWER(:status), LOWER(:statusLabel))))")
    Page<School> searchSchools(
            @Param("city") String city, 
            @Param("country") String country, 
            @Param("programName") String programName, 
            @Param("tagName") String tagName,
            @Param("name") String name,
            @Param("status") String status,
            @Param("statusLabel") String statusLabel,
            Pageable pageable);

    @Query("SELECT s FROM School s LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) DESC NULLS LAST")
    Page<School> findAllByOrderByAverageRateDesc(Pageable pageable);

    @Query("SELECT s FROM School s LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) ASC NULLS LAST")
    Page<School> findAllByOrderByAverageRateAsc(Pageable pageable);
}
