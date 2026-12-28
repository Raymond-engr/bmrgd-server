// Gives published articles that lack them a PDF size and first-page picture.
// Safe to run again: articles that have both are left alone.
import 'dotenv/config';
import mongoose from 'mongoose';
import Article from '../Articles/model/article.model';
import { describePdf } from '../Articles/services/pdfAssets';

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI as string);
  const articles = await Article.find({
    isPublished: true,
    $or: [{ firstPageImage: null }, { pdfSize: null }],
  });

  let failed = 0;
  for (const article of articles) {
    await describePdf(article);
    // Only these two, so an old record that fails other checks still gets them
    await Article.updateOne(
      { _id: article._id },
      {
        firstPageImage: article.firstPageImage,
        pdfSize: article.pdfSize,
      }
    );
    if (!article.firstPageImage) {
      failed += 1;
      console.log(`No picture for ${article._id}: ${article.title}`);
    }
  }

  console.log(`Done: ${articles.length - failed} of ${articles.length}.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
