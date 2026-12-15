import './welcome.css'

export type WelcomePageProps = {
  recentDocuments: string[]
  onCreateNew: () => void
  onOpenFile: () => void
  onOpenRecent: (filePath: string) => void
}

function fileNameOf(filePath: string): string {
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return filePath.slice(lastSeparator + 1)
}

export function WelcomePage({
  recentDocuments,
  onCreateNew,
  onOpenFile,
  onOpenRecent,
}: WelcomePageProps): React.JSX.Element {
  return (
    <div className="welcome-page">
      <div className="welcome-card">
        <h1 className="welcome-title">Hypora</h1>
        <div className="welcome-actions">
          <button type="button" className="welcome-button welcome-button-primary" onClick={onCreateNew}>
            新建文档
          </button>
          <button type="button" className="welcome-button" onClick={onOpenFile}>
            打开文件
          </button>
        </div>
        <section className="welcome-recent" aria-labelledby="welcome-recent-title">
          <h2 id="welcome-recent-title" className="welcome-recent-title">
            最近打开
          </h2>
          {recentDocuments.length === 0 ? (
            <p className="welcome-recent-empty">还没有最近打开的文件</p>
          ) : (
            <ul className="welcome-recent-list">
              {recentDocuments.map((filePath) => (
                <li key={filePath}>
                  <button
                    type="button"
                    className="welcome-recent-item"
                    title={filePath}
                    onClick={() => onOpenRecent(filePath)}
                  >
                    {fileNameOf(filePath)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
