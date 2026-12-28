export type FacultyMap = {
  [key: string]: string[];
};

// Reviewer fields and their departments, taken from the editorial board.
// A field is stored in `assignedFaculty`, a department in `faculty`.
export const fieldDepartments: FacultyMap = {
  Pharmacy: [
    'Clinical Pharmacy and Pharmacy Practice',
    'Pharmaceutical Chemistry',
    'Pharmaceutics and Pharmaceutical Technology',
    'Pharmacognosy',
    'Pharmacology and Toxicology',
  ],
  'Medicine and surgery': [
    'Anatomic Pathology',
    'Child Health',
    'Haematology and Blood Transfusion',
    'Health Services',
    'Medicine',
    'Pharmacology and Therapeutics',
    'Radiology',
    'Surgery',
  ],
  Dentistry: [
    'Clinical Pharmacology and Therapeutics',
    'Oral and Maxillofacial Pathology',
    'Oral and Maxillofacial Surgery',
    'Periodontics',
    'Restorative Dentistry',
  ],
  'Laboratory sciences': [
    'Applied Chemical Science Laboratory Technology',
    'Biomedical Science Laboratory Technology',
    'Chemical Pathology',
    'Medical Laboratory Science',
  ],
  'Nursing, physiotherapy and anatomy': [
    'Anatomy',
    'Nursing Science',
    'Physiotherapy',
  ],
  'Life sciences': [
    'Animal and Environmental Biology',
    'Biochemistry',
    'Microbiology',
    'Plant Biology and Biotechnology',
  ],
  'Veterinary medicine': [
    'Veterinary Physiology and Biochemistry',
    'Veterinary Surgery and Radiology',
  ],
  'Public health, law and society': [
    'Clinical Psychology',
    'Political Science',
  ],
};

export const manuscriptConfig = {
  type: 'biomedical',
};
