import io
import tempfile
import time
import unittest
from pathlib import Path
import numpy as np
import pandas as pd
from backend.app import create_app
from backend.services.preprocessing import preprocess
from backend.services.training import train, prepare_training
from backend.utils.validation import ApiError


def csv_fixture(n=100):
    d = pd.DataFrame({'date': pd.date_range('2025-01-01', periods=n, freq='h'),
                      'clock_error (m)': np.sin(np.arange(n)/5), 'x_error (m)': 3., 'y_error (m)': 4., 'z_error (m)': 0.})
    return d.to_csv(index=False).encode()

class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.app = create_app({'TESTING': True, 'DATA_ROOT': Path(self.temp.name)})
        self.client = self.app.test_client()
    def tearDown(self):
        self.temp.cleanup()
    def upload(self, raw=None, orbit='GEO', options=None):
        import json
        return self.client.post('/api/upload', data={'file': (io.BytesIO(raw or csv_fixture()), 'test.csv'),
                 'options': json.dumps(options or {'orbit_type': orbit, 'date_order': 'day-first'})})
    def test_geo_upload_and_analysis_3d(self):
        r = self.upload(); self.assertEqual(r.status_code, 201)
        dataset = r.json['dataset']; self.assertIsNone(dataset['satellite_count'])
        a = self.client.post('/api/analyze', json={'dataset_id': dataset['id']})
        self.assertEqual(a.json['statistics']['orbit']['avg'], 5.)
        self.assertEqual(a.json['frequency_seconds'], 3600.)
        self.assertEqual(a.json['statistics']['x']['std'], 0.)
    def test_meo_explicit_mapping_partial_and_provenance(self):
        raw = b'date,uploaded (m),modelled (m)\n2025-01-01,9,2\n2025-01-02,8,3\n'
        r = self.upload(raw, options={'orbit_type':'MEO', 'mapping': {'date':'date','clock_raw':'uploaded (m)','clock_modelled':'modelled (m)'}})
        self.assertEqual(r.status_code, 201); d = r.json['dataset']
        self.assertEqual(d['provenance']['clock'], 'uploaded minus modelled'); self.assertNotIn('orbit', d['parameters'])
        a=self.client.post('/api/analyze', json={'dataset_id':d['id']})
        self.assertEqual(a.json['rows'][0]['clock'],7.)
    def test_unknown_units_do_not_compute_3d(self):
        _,m=preprocess(b'date,x_error,y_error,z_error\n2025-01-01,3,4,0\n',{'orbit_type':'GEO'})
        self.assertNotIn('orbit',m['parameters'])
    def test_confirmed_day_first(self):
        f,_=preprocess(b'date,clock_error (m)\n09-01-2025 14:00,1\n',{'orbit_type':'MEO','date_order':'day-first'})
        self.assertEqual(f.iloc[0]['date'],'2025-01-09T14:00:00Z')
    def test_missing_invalid_duplicates_and_sorting(self):
        f,m=preprocess(b'date,clock_error (m)\n2025-01-02,2\n2025-01-01,1\n2025-01-01,1\nbad,3\n2025-01-03,\n2025-01-04,inf\n',{'orbit_type':'GEO'})
        self.assertEqual(len(f),2); self.assertEqual(m['duplicates'],1); self.assertEqual(m['missing'],1)
        self.assertEqual(m['invalid_timestamps'],1); self.assertEqual(m['invalid_values'],2)
        self.assertEqual(f.iloc[0]['date'],'2025-01-01T00:00:00Z')
    def test_conflicting_timestamps_rejected(self):
        with self.assertRaises(ApiError): preprocess(b'date,clock_error\n2025-01-01,1\n2025-01-01,2\n',{'orbit_type':'MEO'})
    def test_invalid_csv(self):
        self.assertEqual(self.upload(b'bad\n1\n').status_code,400)
    def test_access_isolation_and_deletion(self):
        d=self.upload().json['dataset']['id']; other=self.app.test_client()
        self.assertEqual(other.get('/api/results',query_string={'dataset_id':d}).status_code,404)
        self.assertEqual(self.client.delete('/api/datasets/'+d).status_code,200)
        self.assertEqual(self.client.get('/api/results',query_string={'dataset_id':d}).status_code,404)
    def test_origin_access_control(self):
        self.assertEqual(self.client.post('/api/analyze',json={},headers={'Origin':'https://untrusted.example'}).status_code,403)
    def test_random_forest_actual_workflow(self):
        d=self.upload().json['dataset']['id']
        j=self.client.post('/api/train',json={'dataset_id':d,'model':'rf','parameter':'clock','lags':12}).json
        for _ in range(200):
            s=self.client.get('/api/jobs/'+j['id'],query_string={'dataset_id':d}).json
            if s['status']!='training': break
            time.sleep(.05)
        self.assertEqual(s['status'],'trained',s); model=s['result']
        self.assertEqual(model['train_observations'],60); self.assertEqual(model['validation_observations'],20)
        self.assertEqual(model['test_observations'],20)
        actual=np.array([r['actual'] for r in model['evaluation']]); predicted=np.array([r['predicted'] for r in model['evaluation']])
        self.assertAlmostEqual(model['metrics']['mae'],float(np.abs(actual-predicted).mean()))
        self.assertAlmostEqual(model['metrics']['rmse'],float(np.sqrt(((actual-predicted)**2).mean())))
        self.assertAlmostEqual(model['metrics']['r2'],1-float(((actual-predicted)**2).sum()/((actual-actual.mean())**2).sum()))
        p=self.client.post('/api/predict',json={'dataset_id':d,'model_id':model['id'],'horizon':7})
        self.assertEqual(p.status_code,200); self.assertEqual(len(p.json['rows']),7)
        self.assertEqual(p.json['rows'][0]['date'],'2025-01-05T04:00:00Z')
        r=self.client.get('/api/results',query_string={'dataset_id':d}).json
        self.assertEqual(len(r['predictions']),1); self.assertEqual(len(r['models']),1)
    def test_irregular_training_requires_explicit_policy(self):
        f,m=preprocess(csv_fixture(),{'orbit_type':'GEO'}); m['id']='test'
        f.loc[f.index[1],'date']='2025-01-01T01:01:00Z'
        with self.assertRaises(ApiError): train(f,m,{'model':'rf','parameter':'clock'},Path(self.temp.name))
    def test_forward_fill_never_uses_future_values(self):
        f=pd.DataFrame({'date':['2025-01-01T00:00:00Z','2025-01-01T02:00:00Z'],'clock':[1.,100.]})
        regular=prepare_training(f,'clock',3600)
        self.assertEqual(regular.iloc[1]['clock'],1.)
    def test_neural_scaler_only_training_and_real_training(self):
        import importlib.util
        if importlib.util.find_spec('torch') is None:
            self.skipTest('Optional PyTorch dependency is not installed.')
        import joblib
        f,m=preprocess(csv_fixture(),{'orbit_type':'GEO'}); m['id']='test'
        for kind in ('lstm','patchtst'):
            result=train(f,m,{'model':kind,'parameter':'clock','lags':12,'epochs':2},Path(self.temp.name))
            artifact=joblib.load(Path(self.temp.name)/f"{result['id']}.joblib")
            self.assertAlmostEqual(float(artifact['scaler'].mean_[0]),f['clock'].iloc[:60].mean())
            self.assertEqual(len(result['evaluation']),20)
            self.assertTrue(np.isfinite(result['metrics']['mae']))
    def test_insufficient_history(self):
        f,m=preprocess(csv_fixture(30),{'orbit_type':'GEO'}); m['id']='test'
        with self.assertRaises(ApiError): train(f,m,{'model':'rf','parameter':'clock'},Path(self.temp.name))

    def test_training_observation_limit(self):
        f,m=preprocess(csv_fixture(5001),{'orbit_type':'GEO'}); m['id']='test'
        with self.assertRaisesRegex(ApiError, '5,000'):
            train(f,m,{'model':'rf','parameter':'clock'},Path(self.temp.name))

    def test_resampling_bin_limit(self):
        frame=pd.DataFrame({'date':['2020-01-01','2025-01-01'],'clock':[1.,2.]})
        with self.assertRaisesRegex(ApiError,'100,000 bins'):
            prepare_training(frame,'clock',60)

    def test_active_dataset_preserved(self):
        first=self.upload().json['dataset']['id']; self.upload()
        self.client.post('/api/analyze',json={'dataset_id':first})
        self.assertEqual(self.client.get('/api/datasets').json['active_id'],first)

    def test_threshold_validation_and_persistence(self):
        dataset=self.upload().json['dataset']['id']
        prefs=self.client.get('/api/preferences',query_string={'dataset_id':dataset}).json
        prefs['thresholds']['clockWarn']=.1; prefs['thresholds']['clockCrit']=.2
        prefs['acknowledged']=['dataset-actual-clock-2025-01-01-0']
        self.assertEqual(self.client.post('/api/preferences',json={'dataset_id':dataset,**prefs}).status_code,200)
        saved=self.client.get('/api/preferences',query_string={'dataset_id':dataset}).json
        self.assertEqual(saved['thresholds']['clockCrit'],.2); self.assertEqual(saved['acknowledged'],prefs['acknowledged'])
        prefs['thresholds']['clockCrit']=.05
        self.assertEqual(self.client.post('/api/preferences',json={'dataset_id':dataset,**prefs}).status_code,400)

if __name__=='__main__': unittest.main()
