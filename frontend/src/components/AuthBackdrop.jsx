export function AuthBackdrop() {
  return (
    <div className="auth-shapes" aria-hidden="true">
      {/* Large soft floating circles */}
      <span className="auth-shape auth-shape--orb-1" />
      <span className="auth-shape auth-shape--orb-2" />
      <span className="auth-shape auth-shape--orb-3" />

      {/* Crisp hollow rings */}
      <span className="auth-shape auth-shape--ring-1" />
      <span className="auth-shape auth-shape--ring-2" />
      <span className="auth-shape auth-shape--ring-3" />

      {/* Rounded geometric shapes (diamonds & pills) */}
      <span className="auth-shape auth-shape--square-1" />
      <span className="auth-shape auth-shape--square-2" />
      <span className="auth-shape auth-shape--pill-1" />
      <span className="auth-shape auth-shape--pill-2" />

      {/* Small floating accent dots */}
      <span className="auth-shape auth-shape--dot-1" />
      <span className="auth-shape auth-shape--dot-2" />
      <span className="auth-shape auth-shape--dot-3" />
      <span className="auth-shape auth-shape--dot-4" />
    </div>
  )
}
