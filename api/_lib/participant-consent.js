// A participant-uploaded gallery photo/video can be shared under either
// the narrower Fest galleries choice or the broader Common Gallery choice.
export function canUploadParticipantGallery(participant) {
  return participant?.consent_gallery === true || participant?.consent_common_gallery === true;
}

export function canPublishParticipantPortrait(participant) {
  return participant?.consent_common_gallery === true;
}
