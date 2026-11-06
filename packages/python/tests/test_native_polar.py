"""Polar marks and annotations use the same definition in web and native export."""
import importlib.util
import unittest
from array import array
from unittest.mock import patch
import kvickchart as kc


def chart():
    return kc.plot({'angle':array('d',[0,90,180,270]),'radius':array('d',[2,4,3,5])},x='angle',y='radius',kind='polar-bar',angle_unit='degrees',angular_width=50,color_scale={'colors':['#deebf7','#08519c']},sectors=[{'start_angle':350,'end_angle':10,'outer_radius':5,'fill':{'color':'#dc2626','opacity':.2}}])


@unittest.skipUnless(importlib.util.find_spec('kvickchart._kvickchart_native'), 'native extension required')
class NativePolarTests(unittest.TestCase):
    def test_polar_definition_and_native_export_preserve_sector_paint(self):
        c=chart()
        metadata,_=c._snapshot()
        series=metadata['definition']['series'][0]
        assert series['type']=='polar-bar'
        assert series['sectors'][0]['startAngle']==350
        assert series['sectors'][0]['fill']['color']==list(kc.color('#dc2626'))
        with patch('subprocess.Popen',side_effect=AssertionError('native export spawned process')):
            baseline=c.freeze(width=480,height=360).to_bytes()
            styled=c.freeze(width=480,height=360,css='.kvick-axis-tick-label[data-axis-id="x"]{font-size:24px;color:#bc145a}').to_bytes()
        assert baseline.startswith(b'\x89PNG')
        assert styled!=baseline
