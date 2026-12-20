import { lazy, Suspense } from 'react';
import { DesktopShellFrame } from '@/components/shell/DesktopShellFrame';
import { MobileBottomBar } from '@/components/mobile/MobileBottomBar';
import { useMember, type PreviewFrameProps } from '@/features/commons/home/context';

const WorkspacePanels = lazy(() => import('./WorkspacePanels'));

export function WorkspaceOverlays({ scope }: { scope: string }) {
  return (
    <Suspense fallback={null}>
      <WorkspacePanels key={scope} scope={scope} />
    </Suspense>
  );
}

// The same places, history, and identity on both sides of the compass.
// React Router's basename keeps every trip inside the isolated document.
export function PreviewFrame({ account, ...frame }: PreviewFrameProps) {
  const { viewer } = useMember();
  const navigation = { scope: 'preview:' + viewer.handle, account };
  return (
    <DesktopShellFrame
      {...frame}
      navigation={navigation}
      mobileFooter={<MobileBottomBar navigation={navigation} />}
      overlays={frame.frameless ? null : <WorkspaceOverlays scope={navigation.scope} />}
    />
  );
}
