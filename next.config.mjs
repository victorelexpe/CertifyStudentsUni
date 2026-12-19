// En JavaScript para que el servidor no necesite el compilador.
/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  images: { unoptimized: true }, // ya están en su tamaño: el servidor no las transforma
  // Se cargan desde node_modules: leen archivos propios o usan gRPC.
  serverExternalPackages: ['mongoose', 'nodemailer', 'pdfkit', 'qrcode', '@grpc/grpc-js', '@hyperledger/fabric-gateway', '@node-saml/node-saml', '@xmldom/xmldom'],
  outputFileTracingIncludes: { '/certificates/[id]/*': ['./assets/**', './public/brand/**'] },
};

export default config;
