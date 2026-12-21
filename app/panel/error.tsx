"use client";

export default function ErrorPanel() {
  return (
    <div className="vacio" role="alert">
      <h1>No pudimos cargar esta pantalla</h1>
      <p>Puede ser un corte momentáneo. Tus datos no cambiaron.</p>
      <button type="button" className="boton" onClick={() => location.reload()}>
        Probar de nuevo
      </button>
    </div>
  );
}
