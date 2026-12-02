"""Train-from-scratch single-series LSTM / PatchTST-style patch transformer.
No pretrained weights. The patch transformer is not an official PatchTST checkpoint.
"""
import numpy as np
import torch
from torch import nn

class LSTMForecaster(nn.Module):
    def __init__(self, lags):
        super().__init__()
        self.lstm = nn.LSTM(1, 24, batch_first=True)
        self.output = nn.Linear(24, 1)
    def forward(self, x):
        y, _ = self.lstm(x.unsqueeze(-1))
        return self.output(y[:, -1]).squeeze(-1)

class PatchForecaster(nn.Module):
    def __init__(self, lags):
        super().__init__()
        self.patch = 4
        self.embed = nn.Linear(self.patch, 24)
        self.position = nn.Parameter(torch.zeros(1, (lags - self.patch) // 2 + 1, 24))
        layer = nn.TransformerEncoderLayer(24, 4, 48, dropout=0.1, batch_first=True)
        self.encoder = nn.TransformerEncoder(layer, 1, enable_nested_tensor=False)
        self.output = nn.Linear(24, 1)
    def forward(self, x):
        patches = x.unfold(1, self.patch, 2)
        encoded = self.encoder(self.embed(patches) + self.position)
        return self.output(encoded.mean(dim=1)).squeeze(-1)


def fit_neural(model_id, x, y, vx, vy, epochs):
    torch.manual_seed(42)
    torch.set_num_threads(1)
    model = LSTMForecaster(x.shape[1]) if model_id == 'lstm' else PatchForecaster(x.shape[1])
    optimizer = torch.optim.Adam(model.parameters(), lr=0.005)
    criterion = nn.MSELoss()
    tx, ty, tvx, tvy = [torch.tensor(a, dtype=torch.float32) for a in (x, y, vx, vy)]
    best, best_loss = None, float('inf')
    for _ in range(epochs):
        model.train()
        optimizer.zero_grad()
        loss = criterion(model(tx), ty)
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        model.eval()
        with torch.no_grad():
            validation = float(criterion(model(tvx), tvy))
        if validation < best_loss:
            best_loss = validation
            best = {k: v.detach().clone() for k, v in model.state_dict().items()}
    if best is not None:
        model.load_state_dict(best)
    model.eval()
    return model


def predict_neural(model, x):
    with torch.no_grad():
        return model(torch.tensor(np.asarray(x), dtype=torch.float32)).numpy()
