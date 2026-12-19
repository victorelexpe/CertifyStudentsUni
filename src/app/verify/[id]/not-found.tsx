import { Banner } from '@/components/Banner';
import { VerifyForm } from '@/components/VerifyForm';

export default function NotFound() {
  return (
    <>
      <Banner tone="gris" heading="Certificado no encontrado" detail="No hay ningún certificado con ese código. Comprueba que esté completo." />
      <div className="pagina"><div className="panel"><VerifyForm /></div></div>
    </>
  );
}
