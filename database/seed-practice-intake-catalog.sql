-- Seed the local specialty and license catalog used by manual intake.
BEGIN;

DO $local_only$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This local-only seed must run in phorzen_portal_local.';
  END IF;
END
$local_only$;

WITH catalog(specialty_name) AS (
  VALUES
    ('General Physician'),
    ('Dentistry'),
    ('Orthopedics'),
    ('Gynecology'),
    ('Neurology'),
    ('ENT'),
    ('Dermatology'),
    ('Nursing'),
    ('Nurse Practitioner'),
    ('Pediatrics'),
    ('Family Medicine'),
    ('Internal Medicine'),
    ('Cardiology'),
    ('Psychiatry'),
    ('Ophthalmology')
)
INSERT INTO public.specialties (name)
SELECT catalog.specialty_name
FROM catalog
WHERE NOT EXISTS (
  SELECT 1
  FROM public.specialties existing
  WHERE lower(existing.name) = lower(catalog.specialty_name)
);

WITH catalog(license_name, abbreviation) AS (
  VALUES
    ('Doctor of Medicine', 'MD'),
    ('Doctor of Osteopathic Medicine', 'DO'),
    ('Doctor of Dental Surgery', 'DDS'),
    ('Doctor of Dental Medicine', 'DMD'),
    ('Physician Assistant', 'PA'),
    ('Registered Nurse', 'RN'),
    ('Nurse Practitioner', 'NP')
)
INSERT INTO public.licenses (name, abbreviation)
SELECT catalog.license_name, catalog.abbreviation
FROM catalog
WHERE NOT EXISTS (
  SELECT 1
  FROM public.licenses existing
  WHERE lower(existing.name) = lower(catalog.license_name)
     OR upper(existing.abbreviation) = upper(catalog.abbreviation)
);

WITH specialty_licenses(specialty_name, license_abbreviation) AS (
  VALUES
    ('General Physician', 'MD'),
    ('General Physician', 'DO'),
    ('Dentistry', 'DDS'),
    ('Dentistry', 'DMD'),
    ('Orthopedics', 'MD'),
    ('Orthopedics', 'DO'),
    ('Orthopedics', 'PA'),
    ('Gynecology', 'MD'),
    ('Gynecology', 'DO'),
    ('Gynecology', 'NP'),
    ('Neurology', 'MD'),
    ('Neurology', 'DO'),
    ('Neurology', 'PA'),
    ('ENT', 'MD'),
    ('ENT', 'DO'),
    ('ENT', 'PA'),
    ('Dermatology', 'MD'),
    ('Dermatology', 'DO'),
    ('Dermatology', 'NP'),
    ('Dermatology', 'PA'),
    ('Nursing', 'RN'),
    ('Nurse Practitioner', 'NP'),
    ('Pediatrics', 'MD'),
    ('Pediatrics', 'DO'),
    ('Pediatrics', 'NP'),
    ('Family Medicine', 'MD'),
    ('Family Medicine', 'DO'),
    ('Family Medicine', 'NP'),
    ('Internal Medicine', 'MD'),
    ('Internal Medicine', 'DO'),
    ('Internal Medicine', 'NP'),
    ('Cardiology', 'MD'),
    ('Cardiology', 'DO'),
    ('Psychiatry', 'MD'),
    ('Psychiatry', 'DO'),
    ('Ophthalmology', 'MD'),
    ('Ophthalmology', 'DO')
)
INSERT INTO public.specialty_license_mappings (specialty_id, license_id)
SELECT specialty.id, license.id
FROM specialty_licenses mapping
JOIN public.specialties specialty
  ON lower(specialty.name) = lower(mapping.specialty_name)
JOIN public.licenses license
  ON upper(license.abbreviation) = upper(mapping.license_abbreviation)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.specialty_license_mappings existing
  WHERE existing.specialty_id = specialty.id
    AND existing.license_id = license.id
);

COMMIT;

-- Show the saved catalog so pgAdmin confirms the seed completed.
SELECT sp.name AS specialty,
  COALESCE(string_agg(l.abbreviation, ', ' ORDER BY l.abbreviation), 'No license mapping') AS license_types
FROM public.specialties sp
LEFT JOIN public.specialty_license_mappings m ON m.specialty_id = sp.id
LEFT JOIN public.licenses l ON l.id = m.license_id
GROUP BY sp.id, sp.name
ORDER BY lower(sp.name);
