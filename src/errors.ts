export type Params = Record<string, string | number>;

/** Error previsto, con un mensaje que se puede mostrar a la persona usuaria. */
export class AppError extends Error {
  readonly status: number;
  readonly params?: Params; // datos que se insertan en el mensaje, una vez traducido

  constructor(status: number, message: string, params?: Params) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.params = params;
  }
}

export const isAppError = (error: unknown): error is AppError => error instanceof Error && error.name === 'AppError';
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const isDuplicate = (error: unknown) => (error as { code?: number } | null)?.code === 11000;
