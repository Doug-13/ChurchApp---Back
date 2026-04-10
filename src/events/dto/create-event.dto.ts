export type EventMinistryInput = {
  id: string;
  name?: string | null;
  color?: string | null;
  icon?: string | null;
};

export type CreateEventDto = {
  title: string;
  description?: string | null;

  dateLabel: string;
  timeLabel?: string | null;

  location?: string | null;

  coverImageUrl?: string | null;
  galleryUrls?: string[];

  ministries: { id: string; name?: string | null; color?: string | null; icon?: string | null }[];

  blocks?: any;
  visibility?: any;

  // ✅ NOVO
  excludedUserIds?: string[];
};