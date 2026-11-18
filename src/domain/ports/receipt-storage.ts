export interface StoredReceiptRef {
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
}

export interface IReceiptStorage {
  savePrivateReceipt(params: {
    readonly userId: string;
    readonly transactionId: string;
    readonly buffer: Buffer;
    readonly mimeType: string;
  }): Promise<StoredReceiptRef>;

  readPrivateReceipt(relativePath: string): Promise<Buffer>;

  deletePrivateReceipt(relativePath: string): Promise<void>;
}
