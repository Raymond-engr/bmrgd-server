import { Types } from 'mongoose';

export interface AuthorAsEntered {
  user: Types.ObjectId;
  name: string;
  faculty?: string;
  affiliation?: string;
}

/**
 * The author fields of an article, from the authors in printing order. The
 * first is the one readers write to. Affiliations are listed once each, with a
 * mark for every author (0 where none is known).
 */
const authorRecord = (authors: AuthorAsEntered[]) => {
  const each = authors.map((a) =>
    [a.faculty, a.affiliation].filter(Boolean).join(', ')
  );
  const affiliations = [...new Set(each.filter(Boolean))];
  return {
    affiliations,
    authorMarks: each.map((a) => affiliations.indexOf(a) + 1),
    correspondingAuthor: authors[0]?.name,
    authorNames: authors.map(({ user, name }) => ({ user, name })),
  };
};

export default authorRecord;
