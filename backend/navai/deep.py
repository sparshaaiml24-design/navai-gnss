"""LSTM and PatchTST-style forecasters (PyTorch, CPU) trained on chronologically split lag windows."""
import io

import numpy as np
import torch
from torch import nn

torch.set_num_threads(2)
MAX_EPOCHS, PATIENCE = 400, 40


class LSTMForecaster(nn.Module):
    def __init__(self, channels=2, hidden=32):
        super().__init__()
        self.lstm = nn.LSTM(channels, hidden, batch_first=True)
        self.head = nn.Sequential(nn.Linear(hidden, 16), nn.ReLU(), nn.Linear(16, 1))

    def forward(self, x):
        out, _ = self.lstm(x)
        return x[:, -1, 0] + self.head(out[:, -1]).squeeze(-1)  # residual on last observed value


class PatchTSTForecaster(nn.Module):
    """Compact PatchTST: RevIN-style window normalisation, overlapping patches, Transformer encoder, flatten head."""

    def __init__(self, seq_len, channels=2, patch_len=4, stride=2, d_model=32, heads=4, layers=2):
        super().__init__()
        self.patch_len, self.stride = patch_len, stride
        self.n_patches = (seq_len - patch_len) // stride + 1
        self.embed = nn.Linear(patch_len * channels, d_model)
        self.pos = nn.Parameter(torch.zeros(1, self.n_patches, d_model))
        layer = nn.TransformerEncoderLayer(d_model, heads, dim_feedforward=64, dropout=0.1, batch_first=True)
        self.encoder = nn.TransformerEncoder(layer, layers)
        self.head = nn.Linear(self.n_patches * d_model, 1)

    def forward(self, x):
        mean = x[:, :, :1].mean(dim=1, keepdim=True)
        std = x[:, :, :1].std(dim=1, keepdim=True) + 1e-3
        z = torch.cat([(x[:, :, :1] - mean) / std, x[:, :, 1:]], dim=2)
        patches = z.unfold(1, self.patch_len, self.stride)  # (B, n_patches, C, patch_len)
        patches = patches.reshape(z.shape[0], self.n_patches, -1)
        h = self.encoder(self.embed(patches) + self.pos)
        out = self.head(h.flatten(1)).squeeze(-1)
        return out * std[:, 0, 0] + mean[:, 0, 0]  # RevIN de-normalisation


def build(model_type, lags):
    if model_type == "lstm":
        return LSTMForecaster()
    if lags < 8:
        raise ValueError("PatchTST needs at least 8 lag observations (patch length 4, stride 2).")
    return PatchTSTForecaster(lags)


def windows(values, times, lags, scaler):
    vs = (np.asarray(values, float) - scaler["mean"]) / scaler["std"]
    gaps = np.diff(np.asarray(times, float)) / 3600.0 / scaler["gap"]
    x, y = [], []
    for i in range(lags, len(values)):
        x.append(np.stack([vs[i - lags:i], gaps[i - lags:i]], axis=1))
        y.append(vs[i])
    return np.asarray(x, np.float32), np.asarray(y, np.float32)


def window_at(values, times, target_time, lags, scaler):
    v = (np.asarray(values[-lags:], float) - scaler["mean"]) / scaler["std"]
    t = np.asarray(list(times[-lags:]) + [target_time], float)
    g = np.diff(t) / 3600.0 / scaler["gap"]
    return np.asarray([np.stack([v, g], axis=1)], np.float32)


def fit(values, times, lags, n_train, n_val, model_type):
    torch.manual_seed(42)
    np.random.seed(42)
    cut = lags + n_train  # observations available to the training block only
    train_vals = np.asarray(values[:cut], float)
    gaps = np.diff(np.asarray(times[:cut], float)) / 3600.0
    scaler = {"mean": float(train_vals.mean()), "std": float(train_vals.std() or 1.0), "gap": float(np.median(gaps) or 1.0)}
    x, y = windows(values, times, lags, scaler)
    xt, yt = torch.tensor(x), torch.tensor(y)
    tr, va, te = slice(0, n_train), slice(n_train, n_train + n_val), slice(n_train + n_val, len(y))
    model = build(model_type, lags)
    opt = torch.optim.Adam(model.parameters(), lr=3e-3, weight_decay=1e-4)
    loss_fn = nn.MSELoss()
    best, best_state, best_epoch, wait, curve = np.inf, None, 0, 0, []
    gen = torch.Generator().manual_seed(42)
    for epoch in range(1, MAX_EPOCHS + 1):
        model.train()
        perm = torch.randperm(n_train, generator=gen)  # shuffles training windows only; blocks stay chronological
        for b in range(0, n_train, 32):
            idx = perm[b:b + 32]
            opt.zero_grad()
            loss = loss_fn(model(xt[tr][idx]), yt[tr][idx])
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        model.eval()
        with torch.no_grad():
            tl = float(loss_fn(model(xt[tr]), yt[tr]))
            vl = float(loss_fn(model(xt[va]), yt[va]))
        curve.append({"epoch": epoch, "train_mse": tl, "val_mse": vl})
        if vl < best - 1e-6:
            best, best_epoch, wait = vl, epoch, 0
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        else:
            wait += 1
            if wait >= PATIENCE:
                break
    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        pred = model(xt).numpy() * scaler["std"] + scaler["mean"]
    return {"val_pred": pred[va], "test_pred": pred[te], "scaler": scaler, "state_dict": best_state,
            "epochs_run": len(curve), "best_epoch": best_epoch, "loss_curve": curve[:: max(1, len(curve) // 150)],
            "parameters": int(sum(p.numel() for p in model.parameters()))}


def load(artifact):
    model = build(artifact["model_type"], artifact["lags"])
    model.load_state_dict(artifact["state_dict"])
    model.eval()
    return model


def predict_next(model, artifact, values, times, target_time):
    x = torch.tensor(window_at(values, times, target_time, artifact["lags"], artifact["scaler"]))
    with torch.no_grad():
        return float(model(x)[0]) * artifact["scaler"]["std"] + artifact["scaler"]["mean"]


def torch_version():
    return torch.__version__


def available():
    try:
        buf = io.BytesIO()
        torch.save({"ok": torch.zeros(1)}, buf)
        return True, f"PyTorch {torch.__version__} (CPU)"
    except Exception as exc:  # pragma: no cover
        return False, str(exc)
