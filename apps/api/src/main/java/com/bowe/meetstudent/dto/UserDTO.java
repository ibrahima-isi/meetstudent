package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotEmpty;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.springframework.format.annotation.DateTimeFormat;

import java.util.Date;
import java.util.List;

@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
@Data
@AllArgsConstructor
@NoArgsConstructor
@SuperBuilder
public class UserDTO extends AbstractDTO {

    @NotEmpty(message = "prenom vide")
    private String firstname;

    @NotEmpty(message = "Nom vide")
    private String lastname;

    @NotEmpty(message = "Email vide")
    @Email(message = "Vous devez saisir un email  correct")
    private String email;

    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private Date birthday;

    @NotEmpty(message = "mot de passe vide")
    private String password;

    @NotEmpty(message = "Confirmez le mot de passe")
    private String confirmedPassword;
    private Role role;
    private String qualification;

    @com.fasterxml.jackson.annotation.JsonProperty(value = "staffPermissions",
            access = com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY)
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    private java.util.Set<com.bowe.meetstudent.entities.enums.StaffPermission> grantedActions;

    @ToString.Exclude
    private String phone;
    private List<MediaDTO> diplomas;
    private List<MediaDTO> certificates;
    private MediaDTO presentationVideo;
    private List<SchoolDTO> wishlist;
    private String photoUrl;
    private boolean emailVerified;
    /** Expert approval status and rejection reason: sent to the account owner and admins only (UserDTO is only returned to the owner or an admin). */
    private ExpertStatus expertStatus;
    private String expertStatusReason;
}
