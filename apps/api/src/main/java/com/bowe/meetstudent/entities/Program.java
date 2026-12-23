package com.bowe.meetstudent.entities;

import com.bowe.meetstudent.entities.rates.ProgramRate;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.proxy.HibernateProxy;

import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;

@Getter
@Setter
@ToString
@AllArgsConstructor
@NoArgsConstructor
@SuperBuilder
@Entity
@Table(name = "programs")
public class Program extends BaseEntity{

    private Integer duration;

    @Column(length = 1000)
    private String description;

    @Column(name = "available_seats")
    private Integer availableSeats;

    @Column(name = "annual_fee", precision = 10, scale = 2)
    private BigDecimal annualFee;

    @Column(name = "annual_fee_currency", length = 3, nullable = false)
    @org.hibernate.annotations.ColumnDefault("'XOF'")
    private String annualFeeCurrency;

    @Column(length = 20)
    private String level;

    @Column(name = "photo_media_id")
    private Integer photoMediaId;

    @ManyToOne
    @JoinColumn(name = "school_id")
    private School school;

    /**
     * Relation with the accreditations of this program
     */
    @OneToMany(mappedBy = "program", cascade = CascadeType.ALL, orphanRemoval = true)
    @ToString.Exclude
    private List<ProgramAccreditation> programAccreditations;

    @OneToMany(mappedBy = "program", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<ProgramRate> programRates;

    @OneToMany(mappedBy = "program", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Course> courses;

    // Apply the default only on insert: a missing currency on PUT/PATCH must keep the stored one.
    @PrePersist
    void defaultFeeCurrency() {
        if (annualFeeCurrency == null) annualFeeCurrency = "XOF";
    }

    public void addCourse(Course course) {
        if (courses == null) courses = new java.util.ArrayList<>();
        courses.add(course);
        course.setProgram(this);
    }

    public void removeCourse(Course course) {
        if (courses != null) {
            courses.remove(course);
            course.setProgram(null);
        }
    }
}
