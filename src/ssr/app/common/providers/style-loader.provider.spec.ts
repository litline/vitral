import { Component, ViewEncapsulation } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { _CdkPrivateStyleLoader } from '@angular/cdk/private';

import { provideStyleLoader } from './style-loader.provider';

@Component({ template: '', styles: '.first-loader { color: red }', encapsulation: ViewEncapsulation.None })
class First {}

@Component({ template: '', styles: '.second-loader { color: red }', encapsulation: ViewEncapsulation.None })
class Second {}

describe('StyleLoader', () => {
    it('should load the styles of every loader, although they look the same', () => {
        TestBed.configureTestingModule({ providers: [provideStyleLoader()] });
        const loader = TestBed.inject(_CdkPrivateStyleLoader);
        [First, Second, First].forEach((component) => loader.load(component));
        const styles = [...document.querySelectorAll('style')].map((style) => style.textContent);

        expect(styles.filter((style) => style!.includes('first-loader'))).toHaveLength(1);
        expect(styles.filter((style) => style!.includes('second-loader'))).toHaveLength(1);
    });
});
