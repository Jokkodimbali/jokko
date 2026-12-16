/** Fields a doctor can change on their prescription template. */
export type UpdatePrescriptionTemplateInput = {
  tutelle?: string;
  region?: string;
  structure?: string;
  prescripteur?: string;
  qualification?: string;
  adresse?: string;
  telephone?: string;
  piedDePage?: string;
  logoUrl?: string;
  signatureUrl?: string;
  cachetUrl?: string;
};
