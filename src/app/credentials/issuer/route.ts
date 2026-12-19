import { connection } from 'next/server';
import { container } from '@/container';

// Datos públicos para que cualquier lector de credenciales compruebe la firma y la revocación.
export async function GET() {
  await connection();
  return Response.json(container().credentials.issuerProfile());
}
