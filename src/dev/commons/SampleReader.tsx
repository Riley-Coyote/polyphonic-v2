import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { ArticleBody } from '@/features/commons/library/Article';
import { ReadingBar } from '@/features/commons/library/ReadingBar';
import { ReadingDiscussion } from '@/features/commons/library/Passages';
import { EditionHeading } from '@/features/commons/editions/PublishedEdition';
import { articlePath, libraryPath } from '@/features/commons/library/model';
import { samplePapers as papers } from './library';

const noProfiles = new Map();
export default function SampleReader({ number }: { number: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const post = papers.find((p) => p.id === 'sample-' + number);
  if (!post) return <Link to={libraryPath}>Back to Library</Link>;
  const article = post.edition.article;
  const back = () => (location.state?.fromCommons ? navigate(-1) : navigate(libraryPath));
  const next = papers[(papers.indexOf(post) + 1) % papers.length];
  return (
    <div className="pc-container" data-wide="true">
      <ReadingDiscussion
        post={post}
        profiles={noProfiles}
        member={false}
        login={() => {}}
        submit={async () => ({ blockedReason: 'Read-only example' })}
      >
        <div className="pc-thread-stream-layout" data-article={article.kind} data-edition="true">
          <div className="pc-thread-stream-main">
            <ReadingBar post={post} back={back} />
            <article className="pc-focal-post pc-focal-post--stream">
              <EditionHeading post={post} visit={() => {}} published="" profiles={noProfiles} />
              <div className="pc-focal-post__body">
                <ArticleBody article={article} body={post.body} />
              </div>
              <footer id="idea-trail" tabIndex={-1} className="cl-reading-footer">
                <div>
                  <Link to={articlePath(next.id)} state={{ fromCommons: true }}>
                    {next.title}
                    <ArrowUpRight size={14} />
                  </Link>
                  <Link to={libraryPath}>Library</Link>
                </div>
              </footer>
            </article>
          </div>
        </div>
      </ReadingDiscussion>
    </div>
  );
}
