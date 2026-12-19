import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // Se cargan desde node_modules: leen archivos propios o usan gRPC.
  serverExternalPackages: ['mongoose', 'nodemailer', 'pdfkit', 'qrcode', '@grpc/grpc-js', '@hyperledger/fabric-gateway', '@node-saml/node-saml', '@xmldom/xmldom'],
  outputFileTracingIncludes: { '/certificates/[id]/*': ['./assets/**', './public/brand/**'] },
};

export default config;
