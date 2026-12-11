import ArtifactRenderer from './ArtifactRenderer';
import type { Artifact } from '@/stores/artifactStore';

export default function ArtifactCard({ artifact }: { artifact: Artifact }) {
  return (
    <div className="artifact-card" style={{ marginTop: 14 }}>
      <ArtifactRenderer artifact={artifact} compact />
    </div>
  );
}
