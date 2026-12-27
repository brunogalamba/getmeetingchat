export class ErroHttp extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.name = 'ErroHttp';
    this.status = status;
  }
}

export class ErroConfig extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroConfig';
  }
}
