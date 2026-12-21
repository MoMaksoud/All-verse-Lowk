/** The only fields allowed in public profile documents and API responses. */
export function projectPublicProfile(userId, profile) {
  const publicProfile = { userId };
  for (const field of ['username', 'displayName', 'bio', 'profilePicture']) {
    if (typeof profile[field] === 'string') publicProfile[field] = profile[field];
  }
  const createdAt = profile.createdAt;
  const date = typeof createdAt?.toDate === 'function' ? createdAt.toDate() : new Date(
    typeof createdAt === 'string' ? createdAt : NaN
  );
  if (Number.isFinite(date.getTime())) publicProfile.createdAt = date.toISOString();
  return publicProfile;
}
