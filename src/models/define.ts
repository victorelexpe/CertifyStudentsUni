import mongoose, { type Model, type Schema } from 'mongoose';

/** En desarrollo, Next vuelve a cargar los archivos: se reutiliza el modelo ya definido. */
export const define = <T>(name: string, schema: Schema): Model<T> => (
  (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema as unknown as Schema<T>)
);
